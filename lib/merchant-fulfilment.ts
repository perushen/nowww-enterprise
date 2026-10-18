import { prisma } from "@/lib/prisma";
import { adminEmails } from "@/lib/auth/admin";
import { canMerchantTransition } from "@/lib/booking-lifecycle";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, createNotifications, notifyCustomer, notifyOnlineDrivers, scheduleNotificationDelivery } from "@/lib/notifications";
import { newReference } from "@/lib/support";
import { releaseInventoryReservations } from "@/lib/inventory";
import { assertSubstitutionsResolved } from "@/lib/substitutions";
import { assertPartialAdjustmentsResolved } from "@/lib/partial-fulfilment";

import { MerchantActionError } from "@/lib/merchant-action-error";
export { MerchantActionError } from "@/lib/merchant-action-error";

/** Declining is allowed before READY or a General's assignment, never after handover. */
export async function fulfilMerchantOrder(userId: string, bookingId: string, action: "prepare" | "ready" | "reject", reason = "") {
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const vendor = await tx.vendor.findUnique({ where: { userId } });
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!vendor || !booking || booking.vendorId !== vendor.id) throw new MerchantActionError("Order not found", 404);
    if (vendor.approvalStatus !== "APPROVED") throw new MerchantActionError("This merchant account is not approved to fulfil orders", 403);
    if (vendor.proposalOnly) throw new MerchantActionError("This is a pilot store. It fulfils orders once it is switched live.", 403);
    const caseId = `merchant-reject:${booking.id}`;
    if (action === "reject" && booking.status === "CANCELLED" && booking.merchantStatus === "REJECTED") return { rejected: true, repeated: true, caseId };
    if (booking.paymentStatus !== "PAID" || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new MerchantActionError("This paid order is no longer available to fulfil");
    const collection = booking.fulfillment === "collection";
    if (action === "reject") {
      if (!canMerchantTransition(booking.merchantStatus, "REJECTED") || booking.driverId || booking.pickupVerified || !(booking.status === "PENDING" || collection && booking.status === "IN_PROGRESS")) throw new MerchantActionError("This order is ready or has been assigned. Contact support to resolve it.");
      const changed = await tx.booking.updateMany({
        where: { id: booking.id, vendorId: vendor.id, vendor: { approvalStatus: "APPROVED", proposalOnly: false }, status: booking.status, merchantStatus: booking.merchantStatus, paymentStatus: "PAID", driverId: null, pickupVerified: false },
        data: { status: "CANCELLED", merchantStatus: "REJECTED", dispatchReady: false, lifecycleUpdatedAt: new Date() },
      });
      if (!changed.count) {
        const current = await tx.booking.findUniqueOrThrow({ where: { id: booking.id } });
        if (current.status === "CANCELLED" && current.merchantStatus === "REJECTED") return { rejected: true, repeated: true, caseId };
        throw new MerchantActionError("Payment or order status changed. Refresh and try again.");
      }
      await releaseInventoryReservations(booking.id, tx, true);
      const support = await tx.supportCase.create({ data: {
        id: caseId, reference: newReference(), bookingId: booking.id, raisedById: userId, raisedAs: "MERCHANT", category: "MERCHANT_ISSUE", severity: "HIGH", subject: "Merchant cannot fulfil paid order",
        messages: { create: { authorId: userId, authorType: "MERCHANT", body: reason } },
      } });
      await recordBookingEvent({ bookingId: booking.id, event: "CANCELLED", actorType: "MERCHANT", actorId: vendor.id, previousState: booking.status, nextState: "CANCELLED", metadata: { reason, merchantRejected: true, supportReference: support.reference } }, tx);
      await recordBookingEvent({ bookingId: booking.id, event: "SUPPORT_OPENED", actorType: "MERCHANT", actorId: vendor.id, metadata: { reason: "merchant rejection", reference: support.reference, category: "MERCHANT_ISSUE" } }, tx);
      await recordBookingEvent({ bookingId: booking.id, event: "REFUND_REQUESTED", actorType: "MERCHANT", actorId: vendor.id, metadata: { reason: "merchant rejection" } }, tx);
      const cause = `merchant-rejected:${booking.id}`;
      await notifyCustomer({ userId: booking.userId, bookingId: booking.id, title: "Store could not fulfil your order", body: "Your order is cancelled. A full refund has been requested; it is confirmed only when the payment provider verifies it. Our team has the store's reason and will follow up.", type: "MERCHANT_REJECTED", idempotencyKey: cause }, tx);
      await createNotification({ userId, title: "Order rejected — refund follow-up", body: `Case ${support.reference} records your reason. Do not prepare or hand over this order. The customer's refund is awaiting provider verification.`, type: "MERCHANT_REJECTED", data: { bookingId: booking.id, href: "/merchant", audience: "MERCHANT" }, idempotencyKey: cause }, tx);
      const emails = adminEmails();
      const operators = await tx.user.findMany({ where: { OR: [{ role: "ADMIN" }, ...(emails.length ? [{ email: { in: emails } }] : [])] }, select: { id: true }, take: 50 });
      await createNotifications(operators.map(operator => operator.id), { title: "Merchant rejected a paid order", body: `Case ${support.reference}: review the store's reason and verify the full refund.`, type: "MERCHANT_REJECTED", data: { bookingId: booking.id, href: "/admin/support", audience: "OPERATOR" }, idempotencyKey: cause }, tx);
      return { rejected: true, repeated: false, caseId };
    }
    const ready = action === "ready", from = ready ? "PREPARING" : "PENDING", to = ready ? "READY" : "PREPARING";
    if (ready) await assertSubstitutionsResolved(booking.id, tx);
    if (ready) await assertPartialAdjustmentsResolved(booking.id, tx);
    if (booking.merchantStatus === to) return { rejected: false, repeated: true };
    if (!canMerchantTransition(booking.merchantStatus, to)) throw new MerchantActionError("This order is not at that stage");
    const changed = await tx.booking.updateMany({
      where: { id: booking.id, vendorId: vendor.id, vendor: { approvalStatus: "APPROVED", proposalOnly: false }, paymentStatus: "PAID", merchantStatus: from, status: booking.status, driverId: null },
      data: { merchantStatus: to, dispatchReady: ready && !collection, lifecycleUpdatedAt: new Date(), ...(ready && !collection ? { dispatchOpenedAt: new Date() } : {}), ...(collection ? { status: ready ? "ARRIVED" : "IN_PROGRESS" } : {}) },
    });
    if (!changed.count) throw new MerchantActionError("Payment or order status changed. Refresh and try again.");
    await recordBookingEvent({ bookingId: booking.id, event: ready ? "MERCHANT_READY" : "MERCHANT_PREPARING", actorType: "MERCHANT", actorId: vendor.id, previousState: booking.merchantStatus, nextState: to, metadata: { fulfillment: booking.fulfillment } }, tx);
    if (ready && !collection) await recordBookingEvent({ bookingId: booking.id, event: "DISPATCH_OPENED", actorType: "SYSTEM", previousState: "HELD", nextState: "DISPATCHABLE" }, tx);
    const cause = `merchant-${action}:${booking.id}`;
    await notifyCustomer({ userId: booking.userId, bookingId: booking.id, title: ready ? (collection ? "Ready for collection" : "Order ready for pickup") : "Store preparing your order", body: ready ? (collection ? "Your order is ready to collect." : "Your merchant is ready. A nearby General can now accept the delivery.") : `${vendor.businessName} is preparing your items.`, type: ready ? "MERCHANT_READY" : "MERCHANT_ACCEPTED", idempotencyKey: cause }, tx);
    if (ready && !collection) await notifyOnlineDrivers({ bookingId: booking.id, type: booking.type, total: booking.total, idempotencyKey: cause }, tx);
    return { rejected: false, repeated: false };
  });
  scheduleNotificationDelivery();
  if (result.rejected) {
    const { closeChatsForBooking } = await import("@/lib/chat-lifecycle");
    await closeChatsForBooking(bookingId, "merchant rejection");
    // Persist the request first. The configured recovery key reconciles retries;
    // an unavailable provider never turns cancellation into a claimed refund.
    const current = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    if (current.paymentStatus === "PAID") {
      const { requestRefund } = await import("@/lib/recovery");
      await requestRefund(bookingId, current.stripePaymentIntentId, "merchant rejection", { retry: true });
    }
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    return { ok: true, rejected: true, repeated: result.repeated, caseId: result.caseId, refundStatus: after.paymentStatus === "REFUNDED" ? "verified" : "follow_up" };
  }
  return { ok: true, repeated: result.repeated };
}
