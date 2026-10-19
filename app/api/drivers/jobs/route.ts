import { prisma } from "@/lib/prisma";
import { assignedJobForDriver, openJobForDriver } from "@/lib/driver-view";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { ValidationError } from "@/lib/validate";
import { handoverCodeValidity, otpMatches } from "@/lib/otp";
import { notifyBookingLifecycle,notifyCustomer,scheduleNotificationDelivery } from "@/lib/notifications";
import { haversineKm } from "@/lib/ride/geo";
import { freshLocation as fresh } from "@/lib/dispatch";
import { validPlace } from "@/lib/transport";
import { canTransition,driverActionTarget } from "@/lib/booking-lifecycle";
import { recordBookingEvent } from "@/lib/booking-events";
import { mayClaim,settleOffersOnClaim,rejectOffer,liveOffers,openWave } from "@/lib/dispatch-offers";
import { pilotConfig } from "@/lib/pilot-config";
import { enforce } from "@/lib/rate-limit";
import { logError } from "@/lib/observability";
import { assertTransportServiceArea } from "@/lib/service-area";
import { assertDriverDocumentEligibility, DriverDocumentExpiryError, readDriverDocumentExpiry } from "@/lib/driver-document-expiry";
export const runtime="nodejs";
export async function GET(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 const driver=await prisma.driver.findUnique({where:{userId:actor.userId}});
 if(!driver)return jsonOk({jobs:[],reason:"Complete General onboarding first."});
 if(driver.approvalStatus!=="APPROVED")return jsonOk({jobs:[],reason:driver.approvalStatus==="SUSPENDED"?"Your account is suspended. Contact NOWWW support.":"Your account is awaiting NOWWW approval. You cannot receive jobs yet."});
 const documentExpiry=await readDriverDocumentExpiry(actor.userId);
 if(!documentExpiry.canReceiveNewJobs)return jsonOk({jobs:[],reason:documentExpiry.reason});
 if(driver.status!=="ONLINE"||!fresh(driver))return jsonOk({jobs:[],reason:"Go online with a fresh GPS location to receive jobs."});
 const config=pilotConfig();
 // A job nobody has accepted is advertised to every eligible General in range,
 // so it carries no way to contact the customer. The number is added by the
 // assignment, in /api/drivers/me, once this General is the one delivering it.
 const jobs=await prisma.booking.findMany({where:{driverId:null,status:"PENDING",paymentStatus:"PAID",dispatchReady:true,fulfillment:"delivery"},orderBy:{createdAt:"asc"},take:100,include:{orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}});
 const visible=jobs.filter(b=>validPlace(b.pickup)&&haversineKm(b.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})<=config.dispatchMaxRadiusKm&&(b.type!=="RIDE"||(b.aiAgentLog as {productId?:string})?.productId===driver.rideProduct));
 // A job with a live wave is only claimable by the drivers holding an offer, so
 // the feed says which ones are actually this driver's to take, and until when.
 const withOffers=await Promise.all(visible.map(async b=>{
  const live=await liveOffers(b.id);
  const mine=live.find(o=>o.driverId===driver.id);
  const claimable=mine?true:await mayClaim(b.id,driver.id);
  return {...openJobForDriver(b),pickupKm:Math.round(haversineKm(b.pickup as {lat:number;lng:number},{lat:driver.currentLat!,lng:driver.currentLng!})*10)/10,offer:mine?{expiresAt:mine.expiresAt,wave:mine.wave}:null,claimable,claimReason:mine?"offered":live.length?"reserved":claimable?"open":"awaiting_offer"};
 }));
 return jsonOk({jobs:withOffers,offerTtlSeconds:config.offerTtlSeconds});
}
export async function POST(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 let body;try{body=await req.json();}catch{return jsonError("Invalid JSON",400);}
 if(typeof body?.bookingId!=="string"||!["accept","decline","start","arrive","complete","cancel"].includes(body.action))return jsonError("Choose a valid job action",400);
 const limited=enforce(req,"claim",actor.userId,"Too many job actions. Wait a moment and try again.");if(limited)return limited;
 if(body.action!=="decline"){
  const move=driverActionTarget(String(body.action));
  if(!move||!canTransition(move.from,move.to))return jsonError("That job action is not available",409);
 }
 try{
  const driver=await prisma.driver.findUnique({where:{userId:actor.userId},include:{user:{select:{name:true}}}});
  const booking=await prisma.booking.findUnique({where:{id:body.bookingId}});
  if(!driver||!booking||booking.fulfillment!=="delivery")return jsonError("Job not found",404);
  const action=body.action;
  if(action==="decline"){
    const declined=await rejectOffer(booking.id,driver.id);
    return declined?jsonOk({ok:true}):jsonError("You have no live offer for this job",409);
  }
  if(action==="accept"){
    if(driver.approvalStatus!=="APPROVED")return jsonError("Your General account is not approved for dispatch",403);
    if(!fresh(driver)||!validPlace(booking.pickup)||haversineKm(booking.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})>pilotConfig().dispatchMaxRadiusKm)return jsonError("A fresh nearby GPS location is required",409);
    if(booking.type==="RIDE"&&(booking.aiAgentLog as {productId?:string})?.productId!==driver.rideProduct)return jsonError("This ride requires another vehicle category",409);
    if(booking.type==="RIDE"||booking.type==="DELIVERY")assertTransportServiceArea({pickup:booking.pickup,dropoff:booking.dropoff,testMode:(booking.aiAgentLog as {testMode?:boolean}|null)?.testMode===true,driver:{lat:driver.currentLat,lng:driver.currentLng}});
    // While a wave is live the job belongs to the drivers who were offered it.
    if(!(await mayClaim(booking.id,driver.id)))return jsonError("This job is currently offered to another General",409);
    const updated=await prisma.$transaction(async tx=>{
      const locked=await tx.driver.updateMany({where:{id:driver.id,approvalStatus:"APPROVED",status:"ONLINE",locationUpdatedAt:driver.locationUpdatedAt,currentLat:driver.currentLat,currentLng:driver.currentLng,locationAccuracy:driver.locationAccuracy,rideProduct:driver.rideProduct,bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}},data:{status:"BUSY"}});
      if(!locked.count)throw new ValidationError("You already have an active job, or are offline");
      await assertDriverDocumentEligibility(actor.userId,tx);
      const claimed=await tx.booking.updateMany({where:{id:booking.id,status:"PENDING",paymentStatus:"PAID",driverId:null,dispatchReady:true,fulfillment:"delivery"},data:{status:"ASSIGNED",driverId:driver.id,lifecycleUpdatedAt:new Date()}});
      if(!claimed.count)throw new ValidationError("Another General accepted this job, or it is no longer available");
      // Recheck under the booking row lock: a sweep may have opened a wave
      // after the initial eligibility check. Roll back if its offer excludes us.
      if(!(await mayClaim(booking.id,driver.id,new Date(),tx)))throw new ValidationError("This job is currently offered to another General");
      if(!fresh(driver))throw new ValidationError("A fresh nearby GPS location is required");
      const held=await tx.booking.findUniqueOrThrow({where:{id:booking.id}});
      if(held.type!==booking.type)throw new ValidationError("Job details changed. Refresh before accepting.");
      const meta=held.aiAgentLog&&typeof held.aiAgentLog==="object"&&!Array.isArray(held.aiAgentLog)?held.aiAgentLog:{};
      if(!validPlace(held.pickup)||haversineKm(held.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})>pilotConfig().dispatchMaxRadiusKm)throw new ValidationError("A fresh nearby GPS location is required");
      if(held.type==="RIDE"&&meta.productId!==driver.rideProduct)throw new ValidationError("This ride requires another vehicle category");
      if(held.type==="RIDE"||held.type==="DELIVERY")assertTransportServiceArea({pickup:held.pickup,dropoff:held.dropoff,testMode:meta.testMode===true,driver:{lat:driver.currentLat,lng:driver.currentLng}});
      await tx.booking.updateMany({where:{id:booking.id,status:"ASSIGNED",driverId:driver.id},data:{aiAgentLog:{...meta,vehicleIdentity:{vehicle:driver.vehicle,vehicleMake:driver.vehicleMake,vehicleModel:driver.vehicleModel,vehicleYear:driver.vehicleYear,vehicleColour:driver.vehicleColour,plate:driver.plate,rideProduct:driver.rideProduct}}}});
      // Settlement belongs to the assignment. A release cannot open another
      // wave while an older acceptance still has losing offers to supersede.
      const superseded=await settleOffersOnClaim(booking.id,driver.id,new Date(),tx);
      await recordBookingEvent({bookingId:booking.id,event:"DRIVER_ASSIGNED",actorType:"DRIVER",actorId:driver.id,previousState:"PENDING",nextState:"ASSIGNED",metadata:{vehicleCategory:driver.rideProduct,supersededOffers:superseded}},tx);
      await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:"ASSIGNED",driverName:driver.user.name,bookingType:booking.type},tx);
      const updated=await tx.booking.findUniqueOrThrow({where:{id:booking.id},include:{user:{select:{name:true,phone:true}},orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}});
      return updated;
    });
    scheduleNotificationDelivery();
    // There is a person on the way now, so the two of them can talk. Opening the
    // thread never blocks the assignment it belongs to.
    const {openDriverChat}=await import("@/lib/chat-lifecycle");
    await openDriverChat(booking.id);
    return jsonOk({booking:assignedJobForDriver(updated)});
  }
  if(booking.driverId!==driver.id)return jsonError("Not your assignment",403);
  if(booking.paymentStatus!=="PAID")return jsonError("Payment must be confirmed first",409);
  if(action==="cancel"){
    if(booking.status!=="ASSIGNED")return jsonError("Contact support for a trip already in progress",409);
    await prisma.$transaction(async tx=>{
      const changed=await tx.booking.updateMany({where:{id:booking.id,status:"ASSIGNED",driverId:driver.id},data:{status:"PENDING",driverId:null,lifecycleUpdatedAt:new Date(),dispatchOpenedAt:new Date()}});
      if(!changed.count)throw new ValidationError("Job status changed");
      const heldDriver=await tx.driver.update({where:{id:driver.id},data:{status:"BUSY"},select:{approvalStatus:true}});
      const eligibility=await readDriverDocumentExpiry(actor.userId,tx);
      await tx.driver.update({where:{id:driver.id},data:{status:heldDriver.approvalStatus==="APPROVED"&&eligibility.canReceiveNewJobs?"ONLINE":"OFFLINE"}});
      await recordBookingEvent({bookingId:booking.id,event:"DRIVER_RELEASED",actorType:"DRIVER",actorId:driver.id,previousState:"ASSIGNED",nextState:"PENDING"},tx);
      await notifyCustomer({userId:booking.userId,bookingId:booking.id,title:"Finding another General",body:"Your previous General released the job. Your paid request is available for reassignment.",type:"DISPATCH_REQUEUED"},tx);
    });
    scheduleNotificationDelivery();
    const {driverLeftChat}=await import("@/lib/chat-lifecycle");
    await driverLeftChat(booking.id);
    // A released job starts a fresh dispatch window (dispatchOpenedAt above):
    // measured from the first opening, a late release was auto-cancelled and
    // refunded by the next sweep without ever being offered again. And it is
    // offered now, not at the next sweep.
    try{await openWave(booking.id);}catch(e){logError("[drivers.jobs.reoffer]",e,booking.id);}
    return jsonOk({ok:true});
  }
  const expected=action==="start"?"ASSIGNED":action==="arrive"?"IN_PROGRESS":"ARRIVED";
  if(booking.status!==expected)return jsonError("Complete the previous trip stage first",409);
  const point=action==="start"?booking.pickup:booking.dropoff;
  if(!fresh(driver)||!validPlace(point)||haversineKm(point,{lat:driver.currentLat!,lng:driver.currentLng!})>0.5)return jsonError("Update GPS at the pickup or destination before continuing",409);
  const requiresCode=action==="start" || (action==="complete" && booking.type!=="RIDE");
  const status=action==="start"?"IN_PROGRESS":action==="arrive"?"ARRIVED":"COMPLETED";
  const outcome=await prisma.$transaction(async tx=>{
    if(requiresCode){
      // A no-op CAS takes the booking row lock before reading the attempt budget
      // or comparing any secret. Concurrent guesses and renewal serialize here.
      const locked=await tx.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,paymentStatus:"PAID"},data:{status:expected}});
      if(!locked.count)throw new ValidationError("Job status changed. Refresh before continuing.");
      const current=await tx.booking.findUniqueOrThrow({where:{id:booking.id}});
      if(!handoverCodeValidity(current,action==="start"?"pickup":"delivery").valid)return {error:"The handover code has expired or needs renewal. Ask the customer or merchant to refresh it.",status:409};
      if(current.otpAttempts>=5)return {error:"Too many code attempts. Ask the customer or merchant for a new code.",status:429};
      const expectedCode=action==="start"&&current.type!=="RIDE"?current.pickupCode:current.otpCode;
      if(!otpMatches(expectedCode,String(body.otp||""))){
        await tx.booking.updateMany({where:{id:booking.id},data:{otpAttempts:{increment:1}}});
        await recordBookingEvent({bookingId:booking.id,event:"HANDOVER_CODE_REJECTED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:expected,metadata:{stage:action,attempts:current.otpAttempts+1}},tx);
        return {error:"Incorrect handover code",status:400};
      }
    }
    const result=await tx.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,paymentStatus:"PAID",...(requiresCode?{otpAttempts:{lt:5},...(action==="start"&&booking.type!=="RIDE"?{pickupCode:booking.pickupCode}:{otpCode:booking.otpCode})}:{})},data:{status,lifecycleUpdatedAt:new Date(),...(action==="start"?{pickupVerified:true,otpAttempts:0,...(booking.type==="RIDE"?{otpVerified:true}:{})}:{}),...(action==="complete"?{otpVerified:true}:{})}});
    if(!result.count)throw new ValidationError("Job status changed. Refresh before continuing.");
    if(requiresCode){
      const held=await tx.booking.findUniqueOrThrow({where:{id:booking.id}});
      if(!handoverCodeValidity(held,action==="start"?"pickup":"delivery").valid)throw new ValidationError("The handover code has expired or needs renewal. Ask the customer or merchant to refresh it.");
    }
    if(action==="complete"){
      // Finishing remains available after expiry; only the next assignment is
      // blocked. Serialize the final availability against operator review.
      const heldDriver=await tx.driver.update({where:{id:driver.id},data:{status:"BUSY"},select:{approvalStatus:true}});
      const eligibility=await readDriverDocumentExpiry(actor.userId,tx);
      await tx.driver.update({where:{id:driver.id},data:{status:heldDriver.approvalStatus==="APPROVED"&&eligibility.canReceiveNewJobs?"ONLINE":"OFFLINE"}});
    }
    if(action==="start")await recordBookingEvent({bookingId:booking.id,event:booking.type==="RIDE"?"TRIP_STARTED":"PICKUP_VERIFIED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:status},tx);
    if(action==="arrive")await recordBookingEvent({bookingId:booking.id,event:"DRIVER_ARRIVED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:status},tx);
    if(action==="complete"){
      if(booking.type!=="RIDE")await recordBookingEvent({bookingId:booking.id,event:"DELIVERY_VERIFIED",actorType:"CUSTOMER",actorId:booking.userId,previousState:expected,nextState:status},tx);
      await recordBookingEvent({bookingId:booking.id,event:"COMPLETED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:"COMPLETED"},tx);
      const {postCompletion}=await import("@/lib/ledger");
      await postCompletion(booking.id,driver.id,tx);
      const {earnOnCompletion}=await import("@/lib/rewards/earn");
      await earnOnCompletion(booking.id,tx);
    }
    await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:status,driverName:driver.user.name,bookingType:booking.type},tx);
    return {booking:await tx.booking.findUniqueOrThrow({where:{id:booking.id},include:{user:{select:{name:true,phone:true}},orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}})};
  });
  if("error" in outcome)return jsonError(outcome.error!,outcome.status);
  const updated=outcome.booking;
  scheduleNotificationDelivery();
  // Completion, its earning and required notifications committed together.
  if(action==="complete"){
    // The handover happened, so the thread starts its support window.
    const {closeChatsForBooking}=await import("@/lib/chat-lifecycle");
    await closeChatsForBooking(booking.id,"delivery completed");
  }
  return jsonOk({booking:assignedJobForDriver(updated),action});
 }catch(e){
   if(e instanceof DriverDocumentExpiryError)return jsonError(e.message,e.status);
   if(e instanceof ValidationError)return jsonError(e.message,409);
   // Database diagnostics can quote the code in a CAS predicate. Names and
   // error codes suffice here; never log or return those raw diagnostics.
   console.error("[drivers.jobs]",e instanceof Error?e.name:typeof e,String((e as {code?:unknown}|null)?.code??""));
   return jsonError("That job action could not be completed. Refresh and try again.",409);
 }
}

