import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getStripe } from "@/lib/stripe";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { recordBookingEvent } from "@/lib/booking-events";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { logError } from "@/lib/observability";
import { getAdminSession } from "@/lib/auth/admin";
import { notifyBookingLifecycle, scheduleNotificationDelivery } from "@/lib/notifications";
import { releaseInventoryReservations } from "@/lib/inventory";
import { readDriverDocumentExpiry } from "@/lib/driver-document-expiry";
export const runtime="nodejs";

/** What a customer is told when their order is past the point of cancelling here. */
const STARTED_MESSAGE="The store has already started on this order, so it can't be cancelled here. Contact support and we'll sort it out with you.";

/** A store order the store has begun preparing, or that a General has taken. Rides are not affected. */
function storeHasStarted(b:{vendorId:string|null;merchantStatus:string|null;status:string}){
 return Boolean(b.vendorId)&&(b.merchantStatus==="PREPARING"||b.merchantStatus==="READY"||b.status==="ASSIGNED");
}

/** Read-only policy preview. POST still rechecks authoritative state. */
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 const {id}=await params;
 const b=await prisma.booking.findFirst({where:{id,...(actor.role==="ADMIN"?{}:{userId:actor.userId})},select:{status:true,vendorId:true,merchantStatus:true,total:true,totalCents:true,creditAppliedCents:true,paymentStatus:true,paymentProvider:true}});
 if(!b)return jsonError("Booking not found",404);
 const eligible=["PENDING","ASSIGNED"].includes(b.status)&&!storeHasStarted(b);
 const reason=eligible?null:storeHasStarted(b)?STARTED_MESSAGE:"Contact support for a trip or handover already in progress.";
 const refundCents=b.paymentStatus==="PAID"?(b.totalCents??Math.round(b.total*100))-b.creditAppliedCents:null;
 return jsonOk({policy:{eligible,feeCents:0,refundCents,reason,confirmation:refundCents!==null?(b.paymentProvider==="x402"?"Cancellation fee: R0. Test-token refunds need a separate reviewed transfer to the original payer. No transfer is promised or confirmed by cancellation.":"Cancellation fee: R0. We will request a full refund of the payment collected. A request is not confirmation that your bank has credited you."):"Cancellation fee: R0. This ends your request; no completed payment is recorded."}});
}

/**
 * Cancelling reaches the payment provider: it expires a checkout session and,
 * on a paid order, asks for a refund. Those are billed calls to somebody else's
 * API, and they were unlimited. The provider round trip is what the checkout
 * policy exists to bound, so it is the one used here.
 */
const _post = async (req:Request,{params}:{params:Promise<{id:string}>})=>{
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 const limited=await enforceShared(req,"checkout",actor.userId);
 if(limited)return limited;
 const {id}=await params;
 // An operator is decided as the operator desk decides it: the ADMIN role, or
 // an address in ADMIN_EMAILS (a production operator's role may still be USER).
 // Not the local demo's open admin ("public_admin"): there every visitor
 // passes the admin check, and a customer must never get an operator's powers.
 const operator=actor.role==="ADMIN"||await (async()=>{const s=await getAdminSession(req);return s.ok&&s.reason!=="public_admin";})();
 const booking=await prisma.booking.findUnique({where:{id}});
 if(!booking||(booking.userId!==actor.userId&&!operator))return jsonError("Booking not found",404);
 // An operator can also end a trip that is stuck after pickup (a General gone
 // quiet, a customer who cannot give the code), which nothing else could: it
 // sat paid forever and kept the General BUSY. With a written reason, kept on
 // the order's audit trail (owner decision).
 const midTrip=["IN_PROGRESS","ARRIVED"].includes(booking.status);
 if(!["PENDING","ASSIGNED","CANCELLED"].includes(booking.status)&&!(operator&&midTrip))return jsonError("Contact support for a trip or handover already in progress",409);
 const body=await req.json().catch(()=>({})) as {reason?:unknown};
 const reason=typeof body?.reason==="string"?body.reason.trim().slice(0,300):"";
 if(operator&&midTrip&&reason.length<3)return jsonError("Give a reason for cancelling a trip that is under way.",400);
 // Once the store has started on an order, or a General has taken it, a
 // customer's cancel goes to an operator rather than straight to a refund: the
 // store has spent the stock and the General the trip (owner decision). An
 // operator can still cancel here, and with /api/admin/bookings/[id]/cancel at
 // any stage.
 if(!operator&&booking.status!=="CANCELLED"&&storeHasStarted(booking))return jsonError(STARTED_MESSAGE,409);
 try{
  if(booking.stripeSessionId&&booking.paymentStatus==="PENDING"){
   const session=await getStripe().checkout.sessions.retrieve(booking.stripeSessionId);
   if(session.status==="complete")return jsonError("Payment is processing. Refresh before cancelling.",409);
   if(session.status==="open")await getStripe().checkout.sessions.expire(session.id);
  }
  const actorType=operator?"OPERATOR":"CUSTOMER";
  if(booking.status!=="CANCELLED")await prisma.$transaction(async tx=>{
   const changed=await tx.booking.updateMany({where:{id,userId:booking.userId,status:booking.status,driverId:booking.driverId,paymentStatus:booking.paymentStatus,merchantStatus:booking.merchantStatus},data:{status:"CANCELLED",dispatchReady:false,lifecycleUpdatedAt:new Date()}});
   if(!changed.count)throw new Error("Order status changed. Refresh before cancelling.");
   await releaseInventoryReservations(id,tx,true);
   let driverUserId:string|undefined;
   if(booking.driverId){
    // Cancelling must still finish when documents expire mid-job. Only the
    // driver's next availability changes, under the operator review row lock.
    const heldDriver=await tx.driver.update({where:{id:booking.driverId},data:{status:"BUSY"},select:{userId:true,approvalStatus:true}});
    driverUserId=heldDriver.userId;
    const eligibility=await readDriverDocumentExpiry(heldDriver.userId,tx);
    await tx.driver.update({where:{id:booking.driverId},data:{status:heldDriver.approvalStatus==="APPROVED"&&eligibility.canReceiveNewJobs?"ONLINE":"OFFLINE"}});
   }
   await recordBookingEvent({bookingId:id,event:"CANCELLED",actorType,actorId:actor.userId,previousState:booking.status,nextState:"CANCELLED",metadata:{hadDriver:Boolean(booking.driverId),paymentStatus:booking.paymentStatus,...(reason?{reason}:{})}},tx);
   if(booking.paymentStatus==="PAID")await recordBookingEvent({bookingId:id,event:"REFUND_REQUESTED",actorType,actorId:actor.userId,previousState:"PAID",metadata:{reason:"cancellation"}},tx);
   await notifyBookingLifecycle({userId:booking.userId,bookingId:id,event:"CANCELLED",bookingType:booking.type,driverUserId,cancelledBy:operator?"operator":"customer",refund:booking.paymentStatus==="PAID"},tx);
  });
  scheduleNotificationDelivery();
  // The order is already CANCELLED by this point. A refund request that throws
  // (the provider down, a reference missing) used to abort the whole route, so
  // the General kept driving to a cancelled job, the chat stayed open and nobody
  // was told. The failure is recorded on the order's audit trail, as
  // lib/recovery.ts records its own; verified Stripe accounting is atomic, and
  // everything below still runs.
  let refundFollowUp=false;
  if(booking.paymentStatus==="PAID")try{
   if (booking.paymentProvider === "x402") {
    const { recordX402RefundReview } = await import("@/lib/x402-payments");
    refundFollowUp = !(await recordX402RefundReview(id));
   } else if (booking.paymentProvider === "paystack") {
    const { requestPaystackRefund } = await import("@/lib/paystack-payments");
    refundFollowUp = !(await requestPaystackRefund(id, { recordRequest: false }));
   } else {
   if(!booking.stripePaymentIntentId)throw new Error("Order cancelled. Refund needs support: payment reference is unavailable.");
   const { rememberStripeRefund, confirmStripeFullRefund, assertNoPendingPartialRefunds } = await import("@/lib/payments");
   await assertNoPendingPartialRefunds(id);
   const requested = await prisma.bookingEvent.findFirst({ where: { bookingId: id, event: "REFUND_REQUESTED" } });
   if (!requested) await prisma.$transaction(async tx => {
    await recordBookingEvent({bookingId:id,event:"REFUND_REQUESTED",actorType,actorId:actor.userId,previousState:"PAID",metadata:{reason:"cancellation"}},tx);
   });
   const current = await prisma.booking.findUnique({ where: { id } });
   const remembered = (current?.aiAgentLog as { refund?: { id?: unknown } } | null)?.refund;
   const refund = typeof remembered?.id === "string" && remembered.id
    ? await getStripe().refunds.retrieve(remembered.id)
    : await getStripe().refunds.create({payment_intent:booking.stripePaymentIntentId},{idempotencyKey:"cancel:"+id});
   await rememberStripeRefund({ bookingId: id, paymentIntentId: booking.stripePaymentIntentId, refund });
   if(refund.status==="succeeded"){
    await confirmStripeFullRefund({ bookingId: id, paymentIntentId: booking.stripePaymentIntentId, refundId: refund.id, amountCents: refund.amount });
   } else {
    refundFollowUp=true;
    await recordBookingEvent({bookingId:id,event:"REFUND_FAILED",actorType:"PROVIDER",actorId:refund.id,previousState:"PAID",metadata:{providerStatus:refund.status||"pending"}});
   }
  }
  }catch(e){
   // getErrorMessage keeps a reason written for a person and withholds a raw
   // provider or database message, which can carry the values it failed on.
   refundFollowUp=true;
   await recordBookingEvent({bookingId:id,event:"REFUND_FAILED",actorType:"SYSTEM",previousState:"PAID",metadata:{reason:getErrorMessage(e,"refund request failed")}});
  }
  // An order that never got paid for gives its credit straight back. A paid one
  // goes through the refund path instead, which returns the credit to its own lot.
  if(booking.paymentStatus!=="PAID"&&booking.creditAppliedCents>0){
   try{
    const {releaseReservation}=await import("@/lib/rewards/ledger");
    await releaseReservation(id,"Order cancelled before payment");
    await prisma.booking.updateMany({where:{id,paymentStatus:{not:"PAID"}},data:{creditAppliedCents:0}});
   }catch(e){logError("[cancel.credit]", e);}
  }
  const {closeChatsForBooking}=await import("@/lib/chat-lifecycle");
  await closeChatsForBooking(id,"order cancelled");
  // Still a success: the order is cancelled. The customer is told the refund
  // is being followed up rather than shown an error that reads as "not cancelled".
  // The same view as the order's own page: a store order's pickup code is the
  // store's, for the General, and never the customer's to see.
  const after=await prisma.booking.findUnique({where:{id}});
  // Nor the payment provider's references: those are the operator's.
  const owner=after&&after.userId===actor.userId&&!operator;
  return jsonOk({booking:owner?{...after,aiAgentLog:undefined,...(after.vendorId?{pickupCode:undefined}:{}),stripeSessionId:undefined,stripePaymentIntentId:undefined,ozowTransactionId:undefined,ozowReference:undefined}:after,...(refundFollowUp?{message:"Your order is cancelled. We could not confirm the refund just now; our team will follow it up."}:{})});
 }catch(e){return jsonError(getErrorMessage(e,"We could not cancel that. Refresh and check its current status."),409);}
}

export const POST = observed("/api/bookings/[id]/cancel", _post);

