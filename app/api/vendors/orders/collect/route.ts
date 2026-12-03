import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { enforceShared } from "@/lib/rate-limit-store";
import { handoverCodeValidity, otpMatches } from "@/lib/otp";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, scheduleNotificationDelivery } from "@/lib/notifications";
import { postCompletion } from "@/lib/ledger";
import { earnOnCompletion } from "@/lib/rewards/earn";
import { MerchantActionError } from "@/lib/merchant-action-error";

export const runtime = "nodejs";

/** The customer keeps the handover secret; the store verifies it at the counter. */
export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["VENDOR"])) return jsonError("Merchants only", 403);
  const limited = await enforceShared(req, "claim", actor.userId);
  if (limited) return limited;
  let body;
  try { body = await req.json(); } catch { return jsonError("Enter the customer's collection code", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["bookingId", "code"].includes(key)) || typeof body.bookingId !== "string" || !body.bookingId || body.bookingId.length > 150 || typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) return jsonError("Enter the six-digit collection code from the customer", 400);
  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${body.bookingId} FOR UPDATE`;
      const vendor = await tx.vendor.findUnique({ where: { userId: actor.userId } });
      const booking = await tx.booking.findUnique({ where: { id: body.bookingId } });
      if (!vendor || !booking || booking.vendorId !== vendor.id || booking.fulfillment !== "collection" || booking.driverId) throw new MerchantActionError("Collection order not found", 404);
      if (booking.status === "COMPLETED" && booking.otpVerified) return { ok: true, repeated: true };
      if (vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly) throw new MerchantActionError("This merchant is not approved to hand over orders", 403);
      if (booking.status !== "ARRIVED" || booking.merchantStatus !== "READY" || booking.paymentStatus !== "PAID") throw new MerchantActionError("Only a paid order marked ready can be collected");
      if (booking.otpAttempts >= 5) throw new MerchantActionError("Too many incorrect codes. Ask the customer to refresh the handover code.", 429);
      if (!handoverCodeValidity(booking, "delivery").valid) throw new MerchantActionError("This collection code expired. Ask the customer to refresh it before handover.");
      if (!otpMatches(booking.otpCode, body.code)) {
        await tx.booking.update({ where: { id: booking.id }, data: { otpAttempts: { increment: 1 } } });
        await recordBookingEvent({ bookingId: booking.id, event: "HANDOVER_CODE_REJECTED", actorType: "MERCHANT", actorId: vendor.id, metadata: { stage: "collection" } }, tx);
        return { ok: false, repeated: false };
      }
      const changed = await tx.booking.updateMany({ where: { id: booking.id, vendorId: vendor.id, vendor: { approvalStatus: "APPROVED", proposalOnly: false }, status: "ARRIVED", merchantStatus: "READY", paymentStatus: "PAID", fulfillment: "collection", driverId: null, otpVerified: false, otpCode: booking.otpCode }, data: { status: "COMPLETED", otpVerified: true, otpAttempts: 0, lifecycleUpdatedAt: new Date() } });
      if (!changed.count) throw new MerchantActionError("Order or code changed. Refresh before handover.");
      for (const event of ["COLLECTION_CONFIRMED", "COMPLETED"] as const) await recordBookingEvent({ bookingId: booking.id, event, actorType: "MERCHANT", actorId: vendor.id, previousState: "ARRIVED", nextState: "COMPLETED", metadata: { verification: "customer_handover_code" } }, tx);
      await postCompletion(booking.id, null, tx);
      await earnOnCompletion(booking.id, tx);
      await createNotification({ userId: booking.userId, title: "Collection verified", body: "Your store verified the collection code. Your receipt is ready.", type: "COLLECTION_COMPLETED", data: { bookingId: booking.id, href: `/track/${booking.id}` }, idempotencyKey: `collection-completed:${booking.id}` }, tx);
      return { ok: true, repeated: false };
    });
    if (!result.ok) return jsonError("That collection code is incorrect. Check with the customer.", 400);
    scheduleNotificationDelivery();
    const { closeChatsForBooking } = await import("@/lib/chat-lifecycle");
    await closeChatsForBooking(body.bookingId, "collection verified");
    return jsonOk(result);
  } catch (error) { return jsonError(error instanceof MerchantActionError ? error.message : "Could not verify collection. Refresh and check the order before retrying.", error instanceof MerchantActionError ? error.status : 409); }
}
