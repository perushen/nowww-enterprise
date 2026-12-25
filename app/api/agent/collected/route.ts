import { operationalPaymentGuard } from "@/lib/payment-provenance-server";
import { requireNoSettlementSnapshotReview,CommerceSettlementReviewError,SNAPSHOT_REVIEW_TYPE } from "@/lib/commerce-payment-snapshot";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { createNotification } from "@/lib/notifications";
import { recordBookingEvent } from "@/lib/booking-events";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { ownsCollection, collectionPaidReady } from "@/lib/customer-order-status";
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
  if (!identity) return jsonError("Unauthorized", 401);
  const limited = await enforceShared(req, "claim", identity.userId);
  if (limited) return limited;
  let body;
  try { body = await req.json(); } catch { return jsonError("Confirm that you have collected this order", 400); }
  if (typeof body?.bookingId !== "string" || !body.bookingId.trim() || body.confirmed !== true) return jsonError("Confirm that you have collected this order", 400);
  try {
    const booking = await prisma.booking.findUnique({ where: { id: body.bookingId } });
    // The stored booking, not a legacy JSON flag alone, is authoritative.
    if (!booking || !ownsCollection(booking, identity.userId)) return jsonError("Order not found", 404);
    await requireNoSettlementSnapshotReview(booking);
    if (!collectionPaidReady(booking)) return jsonError("This order is not ready for collection", 409);
    const paymentGuard=await operationalPaymentGuard(booking);
    if(!paymentGuard)return jsonError("Payment evidence needs reconciliation. Contact support.",409);
    if (booking.status === "COMPLETED") return jsonOk({ ok: true, bookingId: booking.id, status: "COMPLETED", ...(identity.mode === "supabase" ? {authSubject: identity.supabaseId} : {}) });
    if (booking.status !== "ARRIVED") return jsonError("This order is not ready for collection", 409);

    const result = await prisma.booking.updateMany({
      where: { ...paymentGuard,id: booking.id, userId: identity.userId, vendorId: booking.vendorId,
        fulfillment: "collection", merchantStatus: "READY", status: "ARRIVED",
        paymentStatus: "PAID", driverId: null, dispatchReady: false,paymentEvents:paymentGuard.paymentEvents??{none:{type:SNAPSHOT_REVIEW_TYPE}} },
      data: { status: "COMPLETED", lifecycleUpdatedAt: new Date() },
    });
    if (!result.count) {
      // The concurrent identical winner is success only when the fresh row is
      // still the exact paid collection, never a refund or a different mode.
      const current = await prisma.booking.findUnique({ where: { id: booking.id } });
      if(current)await requireNoSettlementSnapshotReview(current);
      if (current && current.vendorId === booking.vendorId && ownsCollection(current, identity.userId)
          && collectionPaidReady(current) && current.status === "COMPLETED"&&await operationalPaymentGuard(current)) return jsonOk({ ok: true, bookingId: booking.id, status: "COMPLETED", ...(identity.mode === "supabase" ? {authSubject: identity.supabaseId} : {}) });
      return jsonError("This order is not ready for collection", 409);
    }

    await recordBookingEvent({ bookingId: booking.id, event: "COLLECTION_CONFIRMED", actorType: "CUSTOMER", actorId: identity.userId, previousState: "ARRIVED", nextState: "COMPLETED" });
    await recordBookingEvent({ bookingId: booking.id, event: "COMPLETED", actorType: "CUSTOMER", actorId: identity.userId, previousState: "ARRIVED", nextState: "COMPLETED" });
    // Once the collection is committed, independent post-completion tasks
    // must not make a genuine receipt look unsuccessful. Reconciliation owns
    // failed side effects; only the conditional-write winner initiates them.
    try { const { closeChatsForBooking } = await import("@/lib/chat-lifecycle"); await closeChatsForBooking(booking.id, "collection confirmed"); }
    catch (e) { logError("[agent.collected.chat]", e); }
    try { const { earnOnCompletion } = await import("@/lib/rewards/earn"); await earnOnCompletion(booking.id); }
    catch (e) { logError("[agent.collected.rewards]", e); }
    try { const { postCompletion } = await import("@/lib/ledger"); await postCompletion(booking.id, null); }
    catch (e) { logError("[agent.collected.ledger]", e); }
    try {
      const vendor = booking.vendorId ? await prisma.vendor.findUnique({ where: { id: booking.vendorId } }) : null;
      if (vendor) await createNotification({ userId: vendor.userId, title: "Collection confirmed", body: "The customer confirmed receipt of their order.", type: "COLLECTION_COMPLETED", data: { bookingId: booking.id, href: "/merchant" } });
    } catch (e) { logError("[agent.collected.notice]", e); }
    return jsonOk({ ok: true, bookingId: booking.id, status: "COMPLETED", ...(identity.mode === "supabase" ? {authSubject: identity.supabaseId} : {}) });
  } catch (e) {
    if(e instanceof CommerceSettlementReviewError)return jsonError(e.message,409);
    logError("[agent.collected]", e);
    return jsonError("Could not verify collection. Refresh your order before trying again.", 503);
  }
}

export const POST = observed("/api/agent/collected", _post);

