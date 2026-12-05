import { passengerIntakeAllowed } from "@/lib/ride/passenger-release";
import { passengerPickupState } from "@/lib/ride/passenger-pickup";
import { CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { generateOtp } from "@/lib/otp";
import { notifyCustomer } from "@/lib/notifications";
import { jsonError,jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { readJsonObject, ValidationError } from "@/lib/validate";
import { recordBookingEvent } from "@/lib/booking-events";
export const runtime="nodejs";
type Params={params:Promise<{id:string}>};
export async function POST(req:Request,{params}:Params){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 let body:Record<string,unknown>;
 try{body=await readJsonObject(req);}catch(error){
   if(error instanceof ValidationError)return jsonError(error.message,400);
   throw error;
 }
 const {id}=await params;
 const booking=await prisma.booking.findUnique({where:{id},include:{driver:true}});
 if(!booking)return jsonError("Booking not found",404);
 const owner=booking.userId===actor.userId;
 const vendor=actor.role==="VENDOR"?await prisma.vendor.findUnique({where:{userId:actor.userId}}):null;
 const merchant=!!vendor && booking.vendorId===vendor.id;
 const assigned=actor.role==="DRIVER"&&booking.driver?.userId===actor.userId;
 if(!owner&&!assigned&&!merchant&&actor.role!=="ADMIN")return jsonError("Booking not found",404);
 if(booking.paymentProvider===CASH_REHEARSAL_PROVIDER)return jsonError("Use the rehearsal handover instead.",409);
 if(body?.action!=="resend"){
   if(!assigned&&actor.role!=="ADMIN")return jsonError("Assigned General required",403);
   return jsonError("Verify the code through the pickup or completion action in the General app",409);
 }
 const pickup=body.stage==="pickup";
 if(body.stage!==undefined && body.stage!=="pickup" && body.stage!=="delivery")return jsonError("Invalid handover stage",400);
 if(pickup?(actor.role!=="ADMIN"&&!(booking.vendorId?merchant:owner)):(!owner&&actor.role!=="ADMIN"))return jsonError("Customer access required",403);
 if(pickup&&(booking.type==="RIDE"||!["PENDING","ASSIGNED"].includes(booking.status)||booking.pickupVerified))return jsonError("Pickup is already verified or unavailable",409);
 if(booking.paymentStatus!=="PAID"||["COMPLETED","CANCELLED"].includes(booking.status)||(!pickup&&booking.otpVerified))return jsonError("A code cannot be renewed at this stage",409);
 if(booking.type==="RIDE"&&(!owner||!passengerIntakeAllowed(booking.aiAgentLog)||passengerPickupState(booking)!=="near_pickup"))return jsonError("The pickup PIN is available only to the passenger when the assigned General is near pickup.",409);
 // Atomic cooldown survives multiple instances; a new trip stage also starts a short cooldown.
 const before=new Date(Date.now()-60000);
 const code=generateOtp(6);
 const updated=await prisma.booking.updateMany({where:{id,userId:booking.userId,status:booking.status,...(booking.type==="RIDE"?{driverId:booking.driverId,pickupVerified:false}:{}),paymentStatus:"PAID",...(pickup?{pickupVerified:false}:{otpVerified:false}),lifecycleUpdatedAt:{lte:before}},data:{...(pickup?{pickupCode:code}:{otpCode:code}),otpAttempts:0,lifecycleUpdatedAt:new Date()}});
 if(!updated.count)return jsonError("Wait a minute before requesting another code, then refresh",429);
 await recordBookingEvent({bookingId:id,event:"HANDOVER_CODE_REISSUED",actorType:actor.role==="VENDOR"?"MERCHANT":actor.role==="ADMIN"?"OPERATOR":"CUSTOMER",actorId:actor.userId,previousState:booking.status,nextState:booking.status,metadata:{stage:pickup?"pickup":"delivery"}});
 await notifyCustomer({userId:booking.userId,bookingId:id,title:"New handover code",body:"Your handover code has been refreshed. Open your order to view it.",type:"OTP_RESEND"});
 return jsonOk({ok:true,...(pickup?{pickupCode:code}:{otpCode:code})},{headers:{"Cache-Control":"private, no-store"}});
}
