import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getStripe } from "@/lib/stripe";
import { jsonError,jsonOk } from "@/lib/api";
export const runtime="nodejs";
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);
 const {id}=await params;
 const booking=await prisma.booking.findUnique({where:{id}});
 if(!booking||(booking.userId!==actor.userId&&actor.role!=="ADMIN"))return jsonError("Booking not found",404);
 if(!["PENDING","ASSIGNED","CANCELLED"].includes(booking.status))return jsonError("Contact support for a trip or handover already in progress",409);
 try{
  if(booking.stripeSessionId&&booking.paymentStatus==="PENDING"){
   const session=await getStripe().checkout.sessions.retrieve(booking.stripeSessionId);
   if(session.status==="complete")return jsonError("Payment is processing. Refresh before cancelling.",409);
   if(session.status==="open")await getStripe().checkout.sessions.expire(session.id);
  }
  if(booking.status!=="CANCELLED")await prisma.$transaction(async tx=>{
   const changed=await tx.booking.updateMany({where:{id,userId:booking.userId,status:booking.status,driverId:booking.driverId,paymentStatus:booking.paymentStatus},data:{status:"CANCELLED",dispatchReady:false,lifecycleUpdatedAt:new Date()}});
   if(!changed.count)throw new Error("Order status changed. Refresh before cancelling.");
   if(booking.driverId)await tx.driver.update({where:{id:booking.driverId},data:{status:"ONLINE"}});
  });
  if(booking.paymentStatus==="PAID"){
   if(!booking.stripePaymentIntentId)throw new Error("Order cancelled. Refund needs support: payment reference is unavailable.");
   const base=(booking.aiAgentLog&&typeof booking.aiAgentLog==="object"&&!Array.isArray(booking.aiAgentLog))?booking.aiAgentLog:{};
   await prisma.booking.update({where:{id},data:{aiAgentLog:{...base,refund:{status:"requested",requestedAt:new Date().toISOString()}}}});
   const refund=await getStripe().refunds.create({payment_intent:booking.stripePaymentIntentId},{idempotencyKey:"cancel:"+id});
   await prisma.booking.updateMany({where:{id,paymentStatus:"PAID"},data:{...(refund.status==="succeeded"?{paymentStatus:"REFUNDED"}:{}),aiAgentLog:{...base,refund:{id:refund.id,status:refund.status||"pending"}}}});
  }
  const {notifyBookingLifecycle}=await import("@/lib/notifications");
  await notifyBookingLifecycle({userId:booking.userId,bookingId:id,event:"CANCELLED",bookingType:booking.type});
  return jsonOk({booking:await prisma.booking.findUnique({where:{id}})});
 }catch(e){return jsonError(e instanceof Error?e.message:"Cancellation unavailable",409);}
}

