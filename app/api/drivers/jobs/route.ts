import { passengerIntakeAllowed } from "@/lib/ride/passenger-release";
import { passengerPickupState } from "@/lib/ride/passenger-pickup";
import { LIVE_CASH_PROVIDER } from "@/lib/cash-live/policy";
import { CASH_REHEARSAL_PROVIDER } from "@/lib/cash-rehearsal";
import { prisma } from "@/lib/prisma";
import { assignedJobForDriver, openJobForDriver } from "@/lib/driver-view";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { otpMatches } from "@/lib/otp";
import { notifyBookingLifecycle,notifyCustomer } from "@/lib/notifications";
import { haversineKm } from "@/lib/ride/geo";
import { freshLocation as fresh } from "@/lib/dispatch";
import { validPlace } from "@/lib/transport";
import { canTransition,driverActionTarget } from "@/lib/booking-lifecycle";
import { recordBookingEvent } from "@/lib/booking-events";
import { mayClaim,settleOffersOnClaim,rejectOffer,liveOffers,openWave } from "@/lib/dispatch-offers";
import { pilotConfig } from "@/lib/pilot-config";
import { enforce } from "@/lib/rate-limit";
import { logError } from "@/lib/observability";
export const runtime="nodejs";
export async function GET(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 const driver=await prisma.driver.findUnique({where:{userId:actor.userId}});
 if(!driver)return jsonOk({jobs:[],reason:"Complete General onboarding first."});
 if(driver.approvalStatus!=="APPROVED")return jsonOk({jobs:[],reason:driver.approvalStatus==="SUSPENDED"?"Your account is suspended. Contact NOWWW support.":"Your account is awaiting NOWWW approval. You cannot receive jobs yet."});
 if(driver.status!=="ONLINE"||!fresh(driver))return jsonOk({jobs:[],reason:"Go online with a fresh GPS location to receive jobs."});
 const config=pilotConfig();
 // A job nobody has accepted is advertised to every eligible General in range,
 // so it carries no way to contact the customer. The number is added by the
 // assignment, in /api/drivers/me, once this General is the one delivering it.
 const jobs=await prisma.booking.findMany({where:{driverId:null,status:"PENDING",paymentStatus:"PAID",dispatchReady:true,fulfillment:"delivery"},orderBy:{createdAt:"asc"},take:100,include:{orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}});
 const visible=jobs.filter(b=>validPlace(b.pickup)&&haversineKm(b.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})<=config.dispatchMaxRadiusKm&&(b.type!=="RIDE"||(passengerIntakeAllowed(b.aiAgentLog)&&Boolean(driver.plate?.trim())&&(b.aiAgentLog as {productId?:string})?.productId===driver.rideProduct)));
 // A job with a live wave is only claimable by the drivers holding an offer, so
 // the feed says which ones are actually this driver's to take, and until when.
 const withOffers=await Promise.all(visible.map(async b=>{
  const live=await liveOffers(b.id);
  const mine=live.find(o=>o.driverId===driver.id);
  return {...openJobForDriver(b),offer:mine?{expiresAt:mine.expiresAt,wave:mine.wave}:null,claimable:!live.length||Boolean(mine)};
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
  if(booking.paymentProvider===CASH_REHEARSAL_PROVIDER)return jsonError("Use the rehearsal handover instead.",409);
  if(booking.paymentProvider===LIVE_CASH_PROVIDER)return jsonError("Use the cash fulfilment actions for this order.",409);
  const action=body.action;
  if(action==="decline"){
    const declined=await rejectOffer(booking.id,driver.id);
    return declined?jsonOk({ok:true}):jsonError("You have no live offer for this job",409);
  }
  if(booking.type==="RIDE"&&(action==="accept"||action==="start")&&!passengerIntakeAllowed(booking.aiAgentLog))return jsonError("Paid passenger rides are paused. Contact support.",409);
  if(action==="accept"){
    if(driver.approvalStatus!=="APPROVED")return jsonError("Your General account is not approved for dispatch",403);
    if(booking.type==="RIDE"&&!driver.plate?.trim())return jsonError("Add your vehicle registration before accepting passenger rides.",409);
    if(!fresh(driver)||!validPlace(booking.pickup)||haversineKm(booking.pickup,{lat:driver.currentLat!,lng:driver.currentLng!})>pilotConfig().dispatchMaxRadiusKm)return jsonError("A fresh nearby GPS location is required",409);
    if(booking.type==="RIDE"&&(booking.aiAgentLog as {productId?:string})?.productId!==driver.rideProduct)return jsonError("This ride requires another vehicle category",409);
    // While a wave is live the job belongs to the drivers who were offered it.
    if(!(await mayClaim(booking.id,driver.id)))return jsonError("This job is currently offered to another General",409);
    const updated=await prisma.$transaction(async tx=>{
      const locked=await tx.driver.updateMany({where:{id:driver.id,approvalStatus:"APPROVED",status:"ONLINE",locationUpdatedAt:driver.locationUpdatedAt,currentLat:driver.currentLat,currentLng:driver.currentLng,locationAccuracy:driver.locationAccuracy,rideProduct:driver.rideProduct,...(booking.type==="RIDE"?{plate:driver.plate}:{}),bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}}},data:{status:"BUSY"}});
      if(!locked.count)throw new Error("You already have an active job, or are offline");
      const claimed=await tx.booking.updateMany({where:{id:booking.id,status:"PENDING",paymentStatus:"PAID",driverId:null,dispatchReady:true,fulfillment:"delivery"},data:{status:"ASSIGNED",driverId:driver.id,lifecycleUpdatedAt:new Date()}});
      if(!claimed.count)throw new Error("Another General accepted this job, or it is no longer available");
      // Recheck under the booking row lock: a sweep may have opened a wave
      // after the initial eligibility check. Roll back if its offer excludes us.
      if(!(await mayClaim(booking.id,driver.id,new Date(),tx)))throw new Error("This job is currently offered to another General");
      return tx.booking.findUniqueOrThrow({where:{id:booking.id},include:{user:{select:{name:true,phone:true}},orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}});
    });
    const superseded=await settleOffersOnClaim(booking.id,driver.id);
    await recordBookingEvent({bookingId:booking.id,event:"DRIVER_ASSIGNED",actorType:"DRIVER",actorId:driver.id,previousState:"PENDING",nextState:"ASSIGNED",metadata:{vehicleCategory:driver.rideProduct,supersededOffers:superseded}});
    // There is a person on the way now, so the two of them can talk. Opening the
    // thread never blocks the assignment it belongs to.
    const {openDriverChat}=await import("@/lib/chat-lifecycle");
    await openDriverChat(booking.id);
    await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:"ASSIGNED",driverName:driver.user.name,bookingType:booking.type});
    return jsonOk({booking:assignedJobForDriver(updated)});
  }
  if(booking.driverId!==driver.id)return jsonError("Not your assignment",403);
  if(booking.paymentStatus!=="PAID")return jsonError("Payment must be confirmed first",409);
  if(action==="cancel"){
    if(booking.status!=="ASSIGNED")return jsonError("Contact support for a trip already in progress",409);
    await prisma.$transaction(async tx=>{
      const changed=await tx.booking.updateMany({where:{id:booking.id,status:"ASSIGNED",driverId:driver.id},data:{status:"PENDING",driverId:null,lifecycleUpdatedAt:new Date(),dispatchOpenedAt:new Date()}});
      if(!changed.count)throw new Error("Job status changed");
      await tx.driver.update({where:{id:driver.id},data:{status:"ONLINE"}});
    });
    await recordBookingEvent({bookingId:booking.id,event:"DRIVER_RELEASED",actorType:"DRIVER",actorId:driver.id,previousState:"ASSIGNED",nextState:"PENDING"});
    const {driverLeftChat}=await import("@/lib/chat-lifecycle");
    await driverLeftChat(booking.id);
    await notifyCustomer({userId:booking.userId,bookingId:booking.id,title:"Finding another General",body:"Your previous General released the job. Your paid request is available for reassignment.",type:"DISPATCH_REQUEUED"});
    // A released job starts a fresh dispatch window (dispatchOpenedAt above):
    // measured from the first opening, a late release was auto-cancelled and
    // refunded by the next sweep without ever being offered again. And it is
    // offered now, not at the next sweep.
    try{await openWave(booking.id);}catch(e){logError("[drivers.jobs.reoffer]",e,booking.id);}
    return jsonOk({ok:true});
  }
  const expected=action==="start"?"ASSIGNED":action==="arrive"?"IN_PROGRESS":"ARRIVED";
  if(booking.status!==expected)return jsonError("Complete the previous trip stage first",409);
  if(action==="start"&&booking.type==="RIDE"&&passengerPickupState({...booking,driver})!=="near_pickup")
    return jsonError("Use an approved vehicle and update GPS at pickup before starting this ride.",409);
  const point=action==="start"?booking.pickup:booking.dropoff;
  if(!fresh(driver)||!validPlace(point)||haversineKm(point,{lat:driver.currentLat!,lng:driver.currentLng!})>0.5)return jsonError("Update GPS at the pickup or destination before continuing",409);
  const requiresCode=action==="start" || (action==="complete" && booking.type!=="RIDE");
  if(requiresCode){
    if(booking.otpAttempts>=5)return jsonError("Too many code attempts. Ask the customer or merchant for a new code.",429);
    const expectedCode=action==="start"&&booking.type!=="RIDE"?booking.pickupCode:booking.otpCode;
    if(!otpMatches(expectedCode,String(body.otp||""))){
      await prisma.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,otpAttempts:{lt:5}},data:{otpAttempts:{increment:1}}});
      await recordBookingEvent({bookingId:booking.id,event:"HANDOVER_CODE_REJECTED",actorType:"DRIVER",actorId:driver.id,previousState:booking.status,nextState:booking.status,metadata:{stage:action,attempts:booking.otpAttempts+1}});
      return jsonError("Incorrect handover code",400);
    }
  }
  const status=action==="start"?"IN_PROGRESS":action==="arrive"?"ARRIVED":"COMPLETED";
  const updated=await prisma.$transaction(async tx=>{
    const result=await tx.booking.updateMany({where:{id:booking.id,driverId:driver.id,status:expected,paymentStatus:"PAID",...(requiresCode?{otpAttempts:{lt:5},...(action==="start"&&booking.type!=="RIDE"?{pickupCode:booking.pickupCode}:{otpCode:booking.otpCode})}:{})},data:{status,lifecycleUpdatedAt:new Date(),...(action==="start"?{pickupVerified:true,otpAttempts:0,...(booking.type==="RIDE"?{otpVerified:true}:{})}:{}),...(action==="complete"?{otpVerified:true}:{})}});
    if(!result.count)throw new Error("Job status changed. Refresh before continuing.");
    if(action==="complete")await tx.driver.update({where:{id:driver.id},data:{status:"ONLINE"}});
    return tx.booking.findUniqueOrThrow({where:{id:booking.id},include:{user:{select:{name:true,phone:true}},orderLines:{select:{lineTotalCents:true}},vendor:{select:{businessName:true}}}});
  });
  if(action==="start")await recordBookingEvent({bookingId:booking.id,event:booking.type==="RIDE"?"TRIP_STARTED":"PICKUP_VERIFIED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:status});
  if(action==="arrive")await recordBookingEvent({bookingId:booking.id,event:"DRIVER_ARRIVED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:status});
  if(action==="complete"){
    if(booking.type!=="RIDE")await recordBookingEvent({bookingId:booking.id,event:"DELIVERY_VERIFIED",actorType:"CUSTOMER",actorId:booking.userId,previousState:expected,nextState:status});
    await recordBookingEvent({bookingId:booking.id,event:"COMPLETED",actorType:"DRIVER",actorId:driver.id,previousState:expected,nextState:"COMPLETED"});
  }
  // The service was delivered, so the held transport fee is released and split.
  // A ledger failure never reverses a completed handover; reconciliation reports it.
  if(action==="complete"){
    try{const {postCompletion}=await import("@/lib/ledger");await postCompletion(booking.id,driver.id);}
    catch(e){logError("[drivers.jobs.ledger]", e);}
    // The handover happened, so the thread starts its support window.
    const {closeChatsForBooking}=await import("@/lib/chat-lifecycle");
    await closeChatsForBooking(booking.id,"delivery completed");
    // Rewards are earned on completion, never on payment: paying for something
    // that never arrives should not earn anything. A reward failure never stops an
    // order closing, and every grant is idempotent so the next run picks it up.
    try{const {earnOnCompletion}=await import("@/lib/rewards/earn");await earnOnCompletion(booking.id);}
    catch(e){logError("[drivers.jobs.rewards]", e);}
  }
  await notifyBookingLifecycle({userId:booking.userId,bookingId:booking.id,event:status,driverName:driver.user.name,bookingType:booking.type});
  return jsonOk({booking:assignedJobForDriver(updated),action});
 }catch(e){return jsonError(getErrorMessage(e,"That job action could not be completed. Refresh and try again."),409);}
}

