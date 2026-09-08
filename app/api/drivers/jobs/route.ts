import { prisma } from "@/lib/prisma";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { jsonError,jsonOk } from "@/lib/api";
import { publicBookingForDriver,otpMatches } from "@/lib/otp";
import { notifyBookingLifecycle,notifyCustomer } from "@/lib/notifications";
import { haversineKm } from "@/lib/ride/geo";
import { validPlace } from "@/lib/transport";
export const runtime="nodejs";
const fresh=(d:{currentLat:number|null;currentLng:number|null;locationUpdatedAt:Date|null;locationAccuracy:number|null})=>d.currentLat!=null&&d.currentLng!=null&&!!d.locationUpdatedAt&&Date.now()-d.locationUpdatedAt.getTime()<90000&&(d.locationAccuracy??9999)<=200;
export async function GET(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 const driver=await prisma.driver.findUnique({where:{userId:actor.userId}});
 if(!driver||driver.status!=="ONLINE"||!fresh(driver))return jsonOk({jobs:[],reason:"Go online with a fresh GPS location to receive jobs."});
 const jobs=await prisma.booking.findMany({where:{driverId:null,status:"PENDING",paymentStatus:"PAID",dispatchReady:true,fulfillment:"delivery"},orderBy:{createdAt:"asc"},take:100,include:{user:{select:{name:true,phone:true}}}});
 const visible=jobs.filter(b=>validPlace(b.pickup)&&haversineKm(b.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})<=15&&(b.type!=="RIDE"||(b.aiAgentLog as {productId?:string})?.productId===driver.rideProduct));
 return jsonOk({jobs:visible.map(publicBookingForDriver)});
}
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 let body;try{body=await req.json();}catch{return jsonError("Invalid JSON",400);}
 if(typeof body?.bookingId!=="string"||!["accept","start","arrive","complete","cancel"].includes(body.action))return jsonError("Choose a valid job action",400);
 try{
  const driver=await prisma.driver.findUnique({where:{userId:actor.userId},include:{user:{select:{name:true}}}});
  const booking=await prisma.booking.findUnique({where:{id:body.bookingId}});
  if(!driver||!booking||booking.fulfillment!=="delivery")return jsonError("Job not found",404);
  const action=body.action;
  if(action==="accept"){
    if(!fresh(driver)||!validPlace(booking.pickup)||haversineKm(booking.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})>15)return jsonError("A fresh nearby GPS location is required",409);
    if(booking.type==="RIDE"&&(booking.aiAgentLog as {productId?:string})?.productId!==driver.rideProduct)return jsonError("This ride requires another vehicle category",409);
    const updated=await prisma.$transaction(async tx=>{
      const locked=await tx.driver.updateMany({where:{id:driver.id,status:"ONLINE",bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}},data:{status:"BUSY"}});
      if(!locked.count)throw new Error("You already have an active job, or are offline");
      const claimed=await tx.booking.updateMany({where:{id:booking.id,status:"PENDING",paymentStatus:"PAID",driverId:null,dispatchReady:true,fulfillment:"delivery"},data:{status:"ASSIGNED",driverId:driver.id,lifecycleUpdatedAt:new Date()}});
      if(!claimed.count)throw new Error("Another General accepted this job, or it is no longer available");
      return tx.booking.findUniqueOrThrow({where:{id:booking.id},include:{user:{select:{name:true,phone:true}}}});
    });
    await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:"ASSIGNED",driverName:driver.user.name,bookingType:booking.type});
    return jsonOk({booking:publicBookingForDriver(updated)});
  }
  if(booking.driverId!==driver.id)return jsonError("Not your assignment",403);
  if(booking.paymentStatus!=="PAID")return jsonError("Payment must be confirmed first",409);
  if(action==="cancel"){
    if(booking.status!=="ASSIGNED")return jsonError("Contact support for a trip already in progress",409);
    await prisma.$transaction(async tx=>{
      const changed=await tx.booking.updateMany({where:{id:booking.id,status:"ASSIGNED",driverId:driver.id},data:{status:"PENDING",driverId:null,lifecycleUpdatedAt:new Date()}});
      if(!changed.count)throw new Error("Job status changed");
      await tx.driver.update({where:{id:driver.id},data:{status:"ONLINE"}});
    });
    await notifyCustomer({userId:booking.userId,bookingId:booking.id,title:"Finding another General",body:"Your previous General released the job. Your paid request is available for reassignment.",type:"DISPATCH_REQUEUED"});
    return jsonOk({ok:true});
  }
  const expected=action==="start"?"ASSIGNED":action==="arrive"?"IN_PROGRESS":"ARRIVED";
  if(booking.status!==expected)return jsonError("Complete the previous trip stage first",409);
  const point=action==="start"?booking.pickup:booking.dropoff;
  if(!fresh(driver)||!validPlace(point)||haversineKm(point,{lat:driver.currentLat!,lng:driver.currentLng!})>0.5)return jsonError("Update GPS at the pickup or destination before continuing",409);
  const requiresCode=action==="start" || (action==="complete" && booking.type!=="RIDE");
  if(requiresCode){
    if(booking.otpAttempts>=5)return jsonError("Too many code attempts. Ask the customer or merchant for a new code.",429);
    const expectedCode=action==="start"&&booking.type!=="RIDE"?booking.pickupCode:booking.otpCode;
    if(!otpMatches(expectedCode,String(body.otp||""))){
      await prisma.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,otpAttempts:{lt:5}},data:{otpAttempts:{increment:1}}});
      return jsonError("Incorrect handover code",400);
    }
  }
  const status=action==="start"?"IN_PROGRESS":action==="arrive"?"ARRIVED":"COMPLETED";
  const updated=await prisma.$transaction(async tx=>{
    const result=await tx.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,paymentStatus:"PAID",...(requiresCode?{otpAttempts:{lt:5}}:{})},data:{status,lifecycleUpdatedAt:new Date(),...(action==="start"?{pickupVerified:true,otpAttempts:0,...(booking.type==="RIDE"?{otpVerified:true}:{})}:{}),...(action==="complete"?{otpVerified:true}:{})}});
    if(!result.count)throw new Error("Job status changed. Refresh before continuing.");
    if(action==="complete")await tx.driver.update({where:{id:driver.id},data:{status:"ONLINE"}});
    return tx.booking.findUniqueOrThrow({where:{id:booking.id}});
  });
  await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:status,driverName:driver.user.name,bookingType:booking.type});
  return jsonOk({booking:publicBookingForDriver(updated),action});
 }catch(e){return jsonError(e instanceof Error?e.message:"Job action failed",409);}
}

