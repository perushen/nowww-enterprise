import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { createNotification } from "@/lib/notifications";
import { recordBookingEvent } from "@/lib/booking-events";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { logError } from "@/lib/observability";
export const runtime = "nodejs";

/**
 * Confirming a collection completes a booking, posts to the ledger and earns
 * reward credit. It had no limit and no request id: a failure here was a line
 * in the log with nothing to tie it to the request that caused it, on a path
 * that moves money.
 */
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized",401);
  const limited = await enforceShared(req, "claim", identity.userId);
  if (limited) return limited;
  try {
    const body = await req.json();
    if (typeof body?.bookingId !== "string" || body.confirmed !== true) return jsonError("Confirm that you have collected this order",400);
    const booking = await prisma.booking.findUnique({where:{id:body.bookingId}});
    const commerce = booking?.aiAgentLog as {source?:string;vendorId?:string;fulfillment?:string} | null;
    if (!booking || booking.userId !== identity.userId || commerce?.source !== "noah-commerce" || commerce.fulfillment !== "collection") return jsonError("Order not found",404);
    if (booking.status === "COMPLETED") return jsonOk({ok:true});
    const result = await prisma.booking.updateMany({where:{id:booking.id,userId:identity.userId,status:"ARRIVED",paymentStatus:"PAID"},data:{status:"COMPLETED"}});
    if (!result.count) return jsonError("This order is not ready for collection",409);
    await recordBookingEvent({bookingId:booking.id,event:"COLLECTION_CONFIRMED",actorType:"CUSTOMER",actorId:identity.userId,previousState:"ARRIVED",nextState:"COMPLETED"});
    await recordBookingEvent({bookingId:booking.id,event:"COMPLETED",actorType:"CUSTOMER",actorId:identity.userId,previousState:"ARRIVED",nextState:"COMPLETED"});
    const {closeChatsForBooking}=await import("@/lib/chat-lifecycle");
    await closeChatsForBooking(booking.id,"collection confirmed");
    try{const {earnOnCompletion}=await import("@/lib/rewards/earn");await earnOnCompletion(booking.id);}
    catch(e){logError("[agent.collected.rewards]", e);}
    // A collection has no driver, so any transport component becomes platform
    // revenue. A ledger failure never un-completes a real collection.
    try { const {postCompletion}=await import("@/lib/ledger"); await postCompletion(booking.id,null); }
    catch (e) { logError("[agent.collected.ledger]", e); }
    // Credit is a consequence of the service being delivered, never a reason to
    // hurry it. A failure here never un-completes a real collection either.
    const vendor = commerce.vendorId ? await prisma.vendor.findUnique({where:{id:commerce.vendorId}}) : null;
    if (vendor) await createNotification({userId:vendor.userId,title:"Collection confirmed",body:"The customer confirmed receipt of their order.",type:"COLLECTION_COMPLETED",data:{bookingId:booking.id,href:"/merchant"}});
    return jsonOk({ok:true});
  } catch { return jsonError("Could not confirm collection",400); }
}

export const POST = observed("/api/agent/collected", _post);

