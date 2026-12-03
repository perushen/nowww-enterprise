import { prisma } from "@/lib/prisma";
import { generateOtp, refreshHandoverTiming } from "@/lib/otp";
import { notifyCustomer, scheduleNotificationDelivery } from "@/lib/notifications";
import { jsonError,jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { recordBookingEvent } from "@/lib/booking-events";
export const runtime="nodejs";
type Params={params:Promise<{id:string}>};
export async function POST(req:Request,{params}:Params){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 let body;try{body=await req.json();}catch{return jsonError("Invalid JSON",400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return jsonError("Send a JSON object",400);
 const {id}=await params;
 const booking=await prisma.booking.findUnique({where:{id},include:{driver:true}});
 if(!booking)return jsonError("Booking not found",404);
 const owner=booking.userId===actor.userId;
 const vendor=actor.role==="VENDOR"?await prisma.vendor.findUnique({where:{userId:actor.userId}}):null;
 const merchant=!!vendor && booking.vendorId===vendor.id;
 const assigned=actor.role==="DRIVER"&&booking.driver?.userId===actor.userId;
 if(!owner&&!assigned&&!merchant&&actor.role!=="ADMIN")return jsonError("Booking not found",404);
 if(body?.action!=="resend"){
   if(!assigned&&actor.role!=="ADMIN")return jsonError("Assigned General required",403);
   return jsonError("Verify the code through the pickup or completion action in the General app",409);
 }
 if(body.stage && !["pickup","delivery"].includes(body.stage))return jsonError("Invalid handover stage",400);
 // Existing rider clients call their one code "delivery". It authorizes ride
 // pickup, so both that legacy request and explicit pickup renew that stage.
 const stage=booking.type==="RIDE"||body.stage==="pickup"?"pickup":"delivery";
 const pickup=stage==="pickup"&&booking.type!=="RIDE";
 if(pickup?(actor.role!=="ADMIN"&&!(booking.vendorId?merchant:owner)):(!owner&&actor.role!=="ADMIN"))return jsonError("Customer access required",403);
 if(stage==="pickup"&&(!["PENDING","ASSIGNED"].includes(booking.status)||booking.pickupVerified))return jsonError("Pickup is already verified or unavailable",409);
 if(booking.paymentStatus!=="PAID"||["COMPLETED","CANCELLED"].includes(booking.status)||(!pickup&&booking.otpVerified))return jsonError("A code cannot be renewed at this stage",409);
 // Atomic cooldown survives multiple instances; a new trip stage also starts a short cooldown.
 const before=new Date(Date.now()-60000);
 let code="";const now=new Date();
 try{
   const renewed=await prisma.$transaction(async tx=>{
     const locked=await tx.booking.updateMany({where:{id,userId:booking.userId,type:booking.type,vendorId:booking.vendorId,status:booking.status,paymentStatus:"PAID",...(pickup?{pickupVerified:false}:{otpVerified:false}),lifecycleUpdatedAt:{lte:before}},data:{lifecycleUpdatedAt:now}});
     if(!locked.count)return false;
     const current=await tx.booking.findUniqueOrThrow({where:{id}});
     do{code=generateOtp(6);}while(code===(pickup?current.pickupCode:current.otpCode));
     const issuedAt=new Date();
     await tx.booking.updateMany({where:{id},data:{...(pickup?{pickupCode:code}:{otpCode:code}),otpAttempts:0,lifecycleUpdatedAt:issuedAt,aiAgentLog:refreshHandoverTiming(current.aiAgentLog,stage,issuedAt)}});
     await recordBookingEvent({bookingId:id,event:"HANDOVER_CODE_REISSUED",actorType:actor.role==="VENDOR"?"MERCHANT":actor.role==="ADMIN"?"OPERATOR":"CUSTOMER",actorId:actor.userId,previousState:booking.status,nextState:booking.status,metadata:{stage}},tx);
     await notifyCustomer({userId:booking.userId,bookingId:id,title:"New handover code",body:"Your handover code has been refreshed. Open your order to view it.",type:"OTP_RESEND"},tx);
     return true;
   });
   if(!renewed)return jsonError("Wait a minute before requesting another code, then refresh",429);
   scheduleNotificationDelivery();
   return jsonOk({ok:true,...(pickup?{pickupCode:code}:{otpCode:code})});
 }catch{return jsonError("The code could not be refreshed. Try again in a moment.",409);}
}
