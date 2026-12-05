import { CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { jsonError,jsonOk } from "@/lib/api";
import { notifyCustomer,notifyOnlineDrivers } from "@/lib/notifications";
import { canMerchantTransition } from "@/lib/booking-lifecycle";
import { recordBookingEvent } from "@/lib/booking-events";
export const runtime="nodejs";
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["VENDOR"]))return jsonError("Merchants only",403);
 try{
  const body=await req.json();
  if(typeof body?.bookingId!=="string"||body.action&&!["prepare","ready"].includes(body.action))return jsonError("Invalid order action",400);
  const vendor=await prisma.vendor.findUnique({where:{userId:actor.userId}});
  const booking=await prisma.booking.findUnique({where:{id:body.bookingId}});
  if(!vendor||!booking||booking.vendorId!==vendor.id)return jsonError("Order not found",404);
  if(booking.paymentProvider===CASH_REHEARSAL_PROVIDER)return jsonError("Manage this test order in the cash rehearsal.",409);
  if(vendor.approvalStatus!=="APPROVED")return jsonError("This merchant account is not approved to fulfil orders",403);
  // Nothing a pilot proposal holds was paid for; readying it would offer real Generals a job.
  if(vendor.proposalOnly)return jsonError("This is a pilot store. It fulfils orders once it is switched live.",403);
  const ready=body.action==="ready",from=ready?"PREPARING":"PENDING",to=ready?"READY":"PREPARING";
  if(booking.merchantStatus===to)return jsonOk({ok:true});
  // The permitted move is declared in one place rather than implied by the
  // conditional write below, which still guards the concurrent case.
  if(!canMerchantTransition(booking.merchantStatus,to))return jsonError("This order is not at that stage",409);
  const collection=booking.fulfillment==="collection";
  const changed=await prisma.booking.updateMany({where:{id:booking.id,vendorId:vendor.id,paymentStatus:"PAID",merchantStatus:from,status:{notIn:["CANCELLED","COMPLETED"]}},data:{merchantStatus:to,dispatchReady:ready&&!collection,lifecycleUpdatedAt:new Date(),...(ready&&!collection?{dispatchOpenedAt:new Date()}:{}),...(collection?{status:ready?"ARRIVED":"IN_PROGRESS"}:{})}});
  if(!changed.count)return jsonError("Payment or order status changed. Refresh and try again.",409);
  await recordBookingEvent({bookingId:booking.id,event:ready?"MERCHANT_READY":"MERCHANT_PREPARING",actorType:"MERCHANT",actorId:vendor.id,previousState:booking.merchantStatus,nextState:to,metadata:{fulfillment:booking.fulfillment}});
  if(ready&&!collection)await recordBookingEvent({bookingId:booking.id,event:"DISPATCH_OPENED",actorType:"SYSTEM",previousState:"HELD",nextState:"DISPATCHABLE"});
  await notifyCustomer({userId:booking.userId,bookingId:booking.id,href:`/track/${booking.id}`,title:ready?(collection?"Ready for collection":"Order ready for pickup"):"Store preparing your order",body:ready?(collection?"Your order is ready to collect.":"Your merchant is ready. A nearby General can now accept the delivery."):`${vendor.businessName} is preparing your items.`,type:ready?"MERCHANT_READY":"MERCHANT_ACCEPTED"});
  if(ready&&!collection)await notifyOnlineDrivers({bookingId:booking.id,type:booking.type,total:booking.total});
  return jsonOk({ok:true});
 }catch{return jsonError("Could not update order",400);}
}

