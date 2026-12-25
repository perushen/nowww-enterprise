import { operationalPaymentGuard } from "@/lib/payment-provenance-server";
import { requireNoSettlementSnapshotReview,CommerceSettlementReviewError,isCommerce,SNAPSHOT_REVIEW_TYPE } from "@/lib/commerce-payment-snapshot";
import { prisma } from "@/lib/prisma";
import { generateOtp } from "@/lib/otp";
import { notifyCustomer } from "@/lib/notifications";
import { jsonError,jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { logError } from "@/lib/observability";
import { recordBookingEvent } from "@/lib/booking-events";
export const runtime="nodejs";
type Params={params:Promise<{id:string}>};
export async function POST(req:Request,ctx:Params){
 const response=await renew(req,ctx);
 response.headers.set("Cache-Control","private, no-store");
 return response;
}
async function renew(req:Request,{params}:Params){
 const selectors=new URL(req.url).searchParams.getAll("scope");
 if(selectors.length>1||(selectors.length===1&&selectors[0]!=="self"))return jsonError("Invalid order scope",400);
 const self=selectors[0]==="self";
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 let body;try{body=await req.json();}catch{return jsonError("Invalid JSON",400);}
 const {id}=await params;
 const booking=await prisma.booking.findUnique({where:{id},include:{driver:true}});
 if(!booking||booking.id!==id)return jsonError("Booking not found",404);
 const owner=booking.userId===actor.userId;
 if(self&&!owner)return jsonError("Booking not found",404);
 const vendor=actor.role==="VENDOR"?await prisma.vendor.findUnique({where:{userId:actor.userId}}):null;
 const merchant=!!vendor && booking.vendorId===vendor.id;
 const assigned=actor.role==="DRIVER"&&booking.driver?.userId===actor.userId;
 if(!owner&&!assigned&&!merchant&&actor.role!=="ADMIN")return jsonError("Booking not found",404);
 if(body?.action!=="resend"){
   if(!assigned&&actor.role!=="ADMIN")return jsonError("Assigned Admiral required",403);
   return jsonError("Verify the code through the pickup or completion action in the Admiral app",409);
 }
 const pickup=body.stage==="pickup";
 if(self&&body.stage!=="pickup"&&body.stage!=="delivery")return jsonError("Invalid handover stage",400);
 if(self&&pickup&&booking.vendorId)return jsonError("Customer access required",403);
 if((self&&booking.fulfillment!=="delivery")||booking.fulfillment==="collection")return jsonError("A code cannot be renewed at this stage",409);
 if(body.stage && !["pickup","delivery"].includes(body.stage))return jsonError("Invalid handover stage",400);
 if(pickup?(actor.role!=="ADMIN"&&!(booking.vendorId?merchant:owner)):(!owner&&actor.role!=="ADMIN"))return jsonError("Customer access required",403);
 if(pickup&&(booking.type==="RIDE"||!["PENDING","ASSIGNED"].includes(booking.status)||booking.pickupVerified))return jsonError("Pickup is already verified or unavailable",409);
 if(booking.paymentStatus!=="PAID"||["COMPLETED","CANCELLED"].includes(booking.status)||(!pickup&&booking.otpVerified))return jsonError("A code cannot be renewed at this stage",409);
 try{await requireNoSettlementSnapshotReview(booking)}catch(error){return error instanceof CommerceSettlementReviewError?jsonError(error.message,409):jsonError("Could not verify payment review status. Refresh your order.",503)}
 const paymentGuard=await operationalPaymentGuard(booking);
 if(!paymentGuard)return jsonError("Payment evidence needs reconciliation. Contact support.",409);
 // Atomic cooldown survives multiple instances; a new trip stage also starts a short cooldown.
 const before=new Date(Date.now()-60000);
 const code=generateOtp(6);
 const updated=await prisma.booking.updateMany({where:{...paymentGuard,id,userId:booking.userId,status:booking.status,paymentStatus:"PAID",...(pickup?{pickupVerified:false}:{otpVerified:false}),lifecycleUpdatedAt:{lte:before},...(self?{fulfillment:booking.fulfillment,vendorId:booking.vendorId}: {}),...(isCommerce(booking)?{paymentEvents:paymentGuard.paymentEvents??{none:{type:SNAPSHOT_REVIEW_TYPE}}}:{})},data:{...(pickup?{pickupCode:code}:{otpCode:code}),otpAttempts:0,lifecycleUpdatedAt:new Date()}});
 if(updated.count!==1)return jsonError("Wait a minute before requesting another code, then refresh",429);
 if(self){
  const current=await prisma.booking.findUnique({where:{id}});
  if(current&&current.userId===actor.userId)try{await requireNoSettlementSnapshotReview(current)}catch(error){return error instanceof CommerceSettlementReviewError?jsonError(error.message,409):jsonError("Could not verify payment review status. Refresh your order.",503)}
  if(!current||!await operationalPaymentGuard(current)||current.id!==id||current.userId!==actor.userId||current.fulfillment!=="delivery"||current.vendorId!==booking.vendorId
    ||current.status!==booking.status||current.paymentStatus!=="PAID"||(pickup?current.pickupVerified||current.pickupCode!==code:current.otpVerified||current.otpCode!==code))
    return jsonError("Could not verify the new code. Refresh your order.",409);
 }
 try { await recordBookingEvent({bookingId:id,event:"HANDOVER_CODE_REISSUED",actorType:self?"CUSTOMER":actor.role==="VENDOR"?"MERCHANT":actor.role==="ADMIN"?"OPERATOR":"CUSTOMER",actorId:actor.userId,previousState:booking.status,nextState:booking.status,metadata:{stage:pickup?"pickup":"delivery"}}); } catch(e) {logError("[otp.audit]",e);}
 try { await notifyCustomer({userId:booking.userId,bookingId:id,title:"New handover code",body:"Your handover code has been refreshed. Open your order to view it.",type:"OTP_RESEND"}); } catch(e) {logError("[otp.notice]",e);}
 return jsonOk({ok:true,...(self?{scope:"self",ownerId:actor.userId,bookingId:id,stage:pickup?"pickup":"delivery",...(actor.mode==="supabase"?{authSubject:actor.supabaseId}:{})}:{}),...(pickup?{pickupCode:code}:{otpCode:code})});
}
