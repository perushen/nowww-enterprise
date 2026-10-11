import { prisma } from "@/lib/prisma";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { jsonError,jsonOk } from "@/lib/api";
import { notifyOnlineDrivers } from "@/lib/notifications";
import { canMerchantTransition } from "@/lib/booking-lifecycle";
import { Prisma } from "@prisma/client";
import { flushDeliveries, queueNotificationDelivery } from "@/lib/push/queue";
import { after } from "next/server";
import { enforceShared } from "@/lib/rate-limit-store";
import { logError } from "@/lib/observability";
export const runtime="nodejs";
function deliverAfterResponse(){
 try{after(async()=>{try{await flushDeliveries();}catch(e){logError("[merchant.outbox]",e);}});}catch{/* Worker retries outside a request context. */}
}
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["VENDOR"]))return jsonError("Merchants only",403);
 try{
  const body=await req.json();
  if(!body||typeof body!=="object"||Array.isArray(body)||typeof body.bookingId!=="string"||body.bookingId.length>100||body.action&&!["prepare","ready","reject"].includes(body.action))return jsonError("Invalid order action",400);
  const vendor=await prisma.vendor.findUnique({where:{userId:actor.userId}});
  const booking=await prisma.booking.findUnique({where:{id:body.bookingId}});
  if(!vendor||!booking||booking.vendorId!==vendor.id)return jsonError("Order not found",404);
  if(vendor.approvalStatus!=="APPROVED")return jsonError("This merchant account is not approved to fulfil orders",403);
  // Nothing a pilot proposal holds was paid for; readying it would offer real Generals a job.
  if(vendor.proposalOnly)return jsonError("This store is a pilot proposal. It fulfils orders once it is switched live.",403);
  if(body.action==="reject"){
   const reason=typeof body.reason==="string"?body.reason.trim():"";
   if(reason.length<3||reason.length>300)return jsonError("Give a reason from 3 to 300 characters for rejecting this order.",400);
   const limited=await enforceShared(req,"checkout",actor.userId);if(limited)return limited;
   const rejected=await prisma.$transaction(async tx=>{
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${vendor.id} FOR SHARE`);
    const currentVendor=await tx.vendor.findUnique({where:{id:vendor.id}});
    if(!currentVendor||currentVendor.userId!==actor.userId||currentVendor.approvalStatus!=="APPROVED"||currentVendor.proposalOnly)throw new Error("Merchant changed");
    // The booking lock serializes rejection against preparation, payment and dispatch.
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Booking" WHERE "id" = ${booking.id} FOR UPDATE`);
    const current=await tx.booking.findUnique({where:{id:booking.id}});
    if(!current||current.vendorId!==vendor.id)throw new Error("Order changed");
    if(current.status==="CANCELLED"){
     const prior=await tx.bookingEvent.findFirst({where:{bookingId:current.id,event:"CANCELLED",actorType:"MERCHANT",actorId:vendor.id,metadata:{path:["source"],equals:"merchant_rejection"}}});
     if(!prior)throw new Error("Order already closed");
     return {changed:false,paymentIntentId:current.stripePaymentIntentId};
    }
    // A paid order may be rejected before acceptance. Once preparation or a
    // handover has started, support decides the stock, delivery and refund outcome.
    if(current.status!=="PENDING"||current.paymentStatus!=="PAID"||current.merchantStatus!=="PENDING"||current.driverId||current.pickupVerified)throw new Error("Contact support for an order already accepted or closed");
    const changed=await tx.booking.updateMany({where:{id:current.id,vendorId:vendor.id,status:"PENDING",paymentStatus:"PAID",merchantStatus:"PENDING",driverId:null,pickupVerified:false,vendor:{userId:actor.userId,approvalStatus:"APPROVED",proposalOnly:false}},data:{status:"CANCELLED",dispatchReady:false,lifecycleUpdatedAt:new Date()}});
    if(!changed.count)throw new Error("Order changed");
    // Cancellation and refund intent must either both commit or neither commit.
    // The existing recovery worker reconciles the same provider request after a crash.
    await tx.bookingEvent.create({data:{bookingId:current.id,event:"CANCELLED",actorType:"MERCHANT",actorId:vendor.id,previousState:current.status,nextState:"CANCELLED",metadata:{source:"merchant_rejection",reason}}});
    await tx.bookingEvent.create({data:{bookingId:current.id,event:"REFUND_REQUESTED",actorType:"MERCHANT",actorId:vendor.id,previousState:"PAID",metadata:{source:"merchant_rejection"}}});
    // Inbox and delivery outbox are part of the same commit. No message is sent here.
    for(const userId of [current.userId,vendor.userId]){
     const notification=await tx.notification.create({data:{userId,title:"Order cancelled by the store",body:"The store cannot fulfil this order. The order is cancelled; its refund is awaiting provider confirmation.",type:"MERCHANT_REJECTED",data:{bookingId:current.id,href:userId===current.userId?`/track/${current.id}`:"/merchant"}}});
     await queueNotificationDelivery(notification.id,userId,tx);
    }
    return {changed:true,paymentIntentId:current.stripePaymentIntentId};
   }).catch(()=>null);
   if(!rejected)return jsonError("This order changed, is already accepted, or could not be safely cancelled. Refresh or contact support.",409);
   if(rejected.changed){
    deliverAfterResponse();
    // Shared provider/refund/credit reversal code; never mark refunded from a request.
    try{const {requestRefund}=await import("@/lib/recovery");await requestRefund(booking.id,rejected.paymentIntentId,"merchant rejection",{retry:true});}catch(e){logError("[merchant.reject.refund]",e,booking.id);}
   }
   // Closure is idempotent and is retried on replay if the original response died.
   const {closeChatsForBooking}=await import("@/lib/chat-lifecycle");await closeChatsForBooking(booking.id,"merchant rejected order");
   return jsonOk({ok:true,cancelled:true,refund:"Check the order for authoritative refund status.",replayed:!rejected.changed});
  }
  // A retry is successful only while the order remains paid and operational.
  if(booking.paymentStatus!=="PAID"||["CANCELLED","COMPLETED"].includes(booking.status))return jsonError("This order is unpaid or closed. Refresh before continuing.",409);
  const ready=body.action==="ready",from=ready?"PREPARING":"PENDING",to=ready?"READY":"PREPARING";
  const collection=booking.fulfillment==="collection";
  const changed=await prisma.$transaction(async tx=>{
   await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${vendor.id} FOR SHARE`);
   const currentVendor=await tx.vendor.findUnique({where:{id:vendor.id}});
   if(!currentVendor||currentVendor.userId!==actor.userId||currentVendor.approvalStatus!=="APPROVED"||currentVendor.proposalOnly)throw new Error("Merchant changed");
   await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Booking" WHERE "id" = ${booking.id} FOR UPDATE`);
   const current=await tx.booking.findUnique({where:{id:booking.id}});
   if(!current||current.vendorId!==vendor.id||current.paymentStatus!=="PAID"||["CANCELLED","COMPLETED"].includes(current.status))throw new Error("Order changed");
   if(current.merchantStatus===to)return false;
   if(!canMerchantTransition(current.merchantStatus,to))throw new Error("Invalid stage");
   const result=await tx.booking.updateMany({where:{id:current.id,vendorId:vendor.id,paymentStatus:"PAID",merchantStatus:from,status:current.status,vendor:{userId:actor.userId,approvalStatus:"APPROVED",proposalOnly:false}},data:{merchantStatus:to,dispatchReady:ready&&!collection,lifecycleUpdatedAt:new Date(),...(ready&&!collection?{dispatchOpenedAt:new Date()}:{}),...(collection?{status:ready?"ARRIVED":"IN_PROGRESS"}:{})}});
   if(!result.count)throw new Error("Order changed");
   await tx.bookingEvent.create({data:{bookingId:current.id,event:ready?"MERCHANT_READY":"MERCHANT_PREPARING",actorType:"MERCHANT",actorId:vendor.id,previousState:current.merchantStatus,nextState:to,metadata:{fulfillment:current.fulfillment}}});
   if(ready&&!collection)await tx.bookingEvent.create({data:{bookingId:current.id,event:"DISPATCH_OPENED",actorType:"SYSTEM",previousState:"HELD",nextState:"DISPATCHABLE"}});
   const notification=await tx.notification.create({data:{userId:current.userId,title:ready?(collection?"Ready for collection":"Order ready for pickup"):"Store preparing your order",body:ready?(collection?"Your order is ready to collect.":"Your merchant is ready. A nearby General can now accept the delivery."):`${vendor.businessName} is preparing your items.`,type:ready?"MERCHANT_READY":"MERCHANT_ACCEPTED",data:{bookingId:current.id,href:`/track/${current.id}`,audience:"CUSTOMER"}}});
   await queueNotificationDelivery(notification.id,current.userId,tx);
   return true;
  }).catch(()=>null);
  if(changed===null)return jsonError("Payment, order stage or notification state changed. Refresh and try again.",409);
  if(changed)deliverAfterResponse();
  // Driver alerts are an immediate best effort; the durable dispatch state
  // remains available to the job feed and recovery worker if delivery fails.
  if(changed&&ready&&!collection)try{await notifyOnlineDrivers({bookingId:booking.id,type:booking.type,total:booking.total});}catch(e){logError("[merchant.ready.dispatch]",e,booking.id);}
  return jsonOk({ok:true,replayed:!changed});
 }catch{return jsonError("Could not update order",400);}
}

