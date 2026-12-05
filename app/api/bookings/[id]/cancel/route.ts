import { LIVE_CASH_PROVIDER } from "@/lib/cash-live/policy";
import { CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getStripe } from "@/lib/stripe";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { recordBookingEvent } from "@/lib/booking-events";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { logError } from "@/lib/observability";
import { getAdminSession } from "@/lib/auth/admin";
export const runtime="nodejs";

/** What a customer is told when their order is past the point of cancelling here. */
const STARTED_MESSAGE="The store has already started on this order, so it can't be cancelled here. Contact support and we'll sort it out with you.";

/** A store order the store has begun preparing, or that a General has taken. Rides are not affected. */
function storeHasStarted(b:{vendorId:string|null;merchantStatus:string|null;status:string}){
 return Boolean(b.vendorId)&&(b.merchantStatus==="PREPARING"||b.merchantStatus==="READY"||b.status==="ASSIGNED");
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
 if(booking.paymentProvider===CASH_REHEARSAL_PROVIDER)return jsonError("This synthetic order is managed in the cash rehearsal.",409);
 if(booking.paymentProvider===LIVE_CASH_PROVIDER)return jsonError("Ask Ops for cash-order cancellation or refund. No online refund was initiated.",409);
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
  if(booking.status!=="CANCELLED")await prisma.$transaction(async tx=>{
   const changed=await tx.booking.updateMany({where:{id,userId:booking.userId,status:booking.status,driverId:booking.driverId,paymentStatus:booking.paymentStatus,merchantStatus:booking.merchantStatus},data:{status:"CANCELLED",dispatchReady:false,lifecycleUpdatedAt:new Date()}});
   if(!changed.count)throw new Error("Order status changed. Refresh before cancelling.");
   if(booking.driverId)await tx.driver.update({where:{id:booking.driverId},data:{status:"ONLINE"}});
  });
  const actorType=operator?"OPERATOR":"CUSTOMER";
  if(booking.status!=="CANCELLED")await recordBookingEvent({bookingId:id,event:"CANCELLED",actorType,actorId:actor.userId,previousState:booking.status,nextState:"CANCELLED",metadata:{hadDriver:Boolean(booking.driverId),paymentStatus:booking.paymentStatus,...(reason?{reason}:{})}});
  // The order is already CANCELLED by this point. A refund request that throws
  // (the provider down, a reference missing) used to abort the whole route, so
  // the General kept driving to a cancelled job, the chat stayed open and nobody
  // was told. The failure is recorded on the order's audit trail, as
  // lib/recovery.ts records its own, the refund logic itself is untouched, and
  // everything below still runs.
  let refundFollowUp=false;
  if(booking.paymentStatus==="PAID")try{
   if (booking.paymentProvider === "paystack") {
    const { requestPaystackRefund } = await import("@/lib/paystack-payments");
    await requestPaystackRefund(id);
   } else {
   if(!booking.stripePaymentIntentId)throw new Error("Order cancelled. Refund needs support: payment reference is unavailable.");
   const base=(booking.aiAgentLog&&typeof booking.aiAgentLog==="object"&&!Array.isArray(booking.aiAgentLog))?booking.aiAgentLog:{};
   await prisma.booking.update({where:{id},data:{aiAgentLog:{...base,refund:{status:"requested",requestedAt:new Date().toISOString()}}}});
   await recordBookingEvent({bookingId:id,event:"REFUND_REQUESTED",actorType,actorId:actor.userId,previousState:"PAID",metadata:{reason:"cancellation"}});
   const refund=await getStripe().refunds.create({payment_intent:booking.stripePaymentIntentId},{idempotencyKey:"cancel:"+id});
   await prisma.booking.updateMany({where:{id,paymentStatus:"PAID"},data:{...(refund.status==="succeeded"?{paymentStatus:"REFUNDED"}:{}),aiAgentLog:{...base,refund:{id:refund.id,status:refund.status||"pending"}}}});
   if(refund.status==="succeeded"){
    try{const {postFullRefundReversal}=await import("@/lib/ledger");await postFullRefundReversal(id,"Cancellation refund");}catch(e){logError("[cancel.ledger]", e);}
    await recordBookingEvent({bookingId:id,event:"REFUND_SUCCEEDED",actorType:"PROVIDER",actorId:refund.id,previousState:"PAID",nextState:"REFUNDED"});
   } else {
    // Not succeeded is not failed: a pending refund still needs an operator to watch it.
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
  const {notifyBookingLifecycle}=await import("@/lib/notifications");
  // The General driving to it is told too: without their id the job simply
  // vanished from their screen on the way to the store.
  // Only on the cancellation itself: a retry of one already cancelled tells nobody twice.
  const driverUserId=booking.driverId&&booking.status!=="CANCELLED"?(await prisma.driver.findUnique({where:{id:booking.driverId},select:{userId:true}}))?.userId:undefined;
  await notifyBookingLifecycle({userId:booking.userId,bookingId:id,event:"CANCELLED",bookingType:booking.type,driverUserId,cancelledBy:operator?"operator":"customer",refund:booking.paymentStatus==="PAID"});
  // Still a success: the order is cancelled. The customer is told the refund
  // is being followed up rather than shown an error that reads as "not cancelled".
  // The same view as the order's own page: a store order's pickup code is the
  // store's, for the General, and never the customer's to see.
  const after=await prisma.booking.findUnique({where:{id}});
  // Nor the payment provider's references: those are the operator's.
  const owner=after&&after.userId===actor.userId&&!operator;
  return jsonOk({booking:owner?{...after,...(after.vendorId?{pickupCode:undefined}:{}),stripeSessionId:undefined,stripePaymentIntentId:undefined,ozowTransactionId:undefined,ozowReference:undefined}:after,...(refundFollowUp?{message:"Your order is cancelled. We could not confirm the refund just now; our team will follow it up."}:{})});
 }catch(e){return jsonError(getErrorMessage(e,"We could not cancel that. Refresh and check its current status."),409);}
}

export const POST = observed("/api/bookings/[id]/cancel", _post);

