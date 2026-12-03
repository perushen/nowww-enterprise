import type { Booking, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MerchantActionError } from "@/lib/merchant-action-error";
import { partialFulfilmentEnabled } from "@/lib/partial-policy";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, createNotifications, notifyCustomer, scheduleNotificationDelivery } from "@/lib/notifications";
import { adminEmails } from "@/lib/auth/admin";
import { newReference } from "@/lib/support";

const ACTIVE = ["PROPOSED", "APPROVED", "PENDING", "FAILED"];
function enabled() { if (!partialFulfilmentEnabled()) throw new MerchantActionError("Partial fulfilment needs operator assistance at this stage", 403); }
async function eligible(booking: Booking, tx: Prisma.TransactionClient) {
  if (booking.paymentStatus !== "PAID" || !["PENDING", "PREPARING"].includes(booking.merchantStatus) || booking.driverId || booking.pickupVerified || !(booking.status === "PENDING" || booking.fulfillment === "collection" && booking.status === "IN_PROGRESS")) throw new MerchantActionError("Omitted goods can be reviewed only before readiness or driver assignment");
  if (booking.creditAppliedCents > 0 || await tx.rewardEntry.findFirst({ where: { bookingId: booking.id, kind: "REDEMPTION", status: { in: ["RESERVED", "POSTED"] } }, select: { id: true } })) throw new MerchantActionError("Credit-bearing partial refunds need an operator's allocation review");
}
async function quantityBudget(bookingId: string, orderLineId: string, quantity: number, tx: Prisma.TransactionClient, excludeId?: string) {
  const lines = await tx.orderLine.findMany({ where: { bookingId } });
  const approved = await tx.partialAdjustment.findMany({ where: { bookingId, status: { in: ["APPROVED", "PENDING", "CONFIRMED", "FAILED"] }, ...(excludeId ? { id: { not: excludeId } } : {}) } });
  const line = lines.find(line => line.id === orderLineId);
  const omittedHere = approved.filter(row => row.orderLineId === orderLineId).reduce((sum, row) => sum + row.quantity, 0);
  const omittedAll = approved.reduce((sum, row) => sum + row.quantity, 0);
  if (!line || omittedHere + quantity > line.quantity) throw new MerchantActionError("Omitted quantity exceeds the remaining original line", 400);
  if (lines.reduce((sum, line) => sum + line.quantity, 0) - omittedAll - quantity < 1) throw new MerchantActionError("At least one goods unit must still be fulfilled. Cancel the whole order for a full refund instead.", 400);
  return line;
}

export async function assertPartialAdjustmentsResolved(bookingId: string, tx: Prisma.TransactionClient) {
  const rows = await tx.partialAdjustment.findMany({ where: { bookingId }, select: { status: true, orderLineId: true } });
  if (rows.some(row => ACTIVE.includes(row.status))) throw new MerchantActionError("The omitted-goods refund is not yet provider-verified and accounted for. Do not mark this order ready.");
  const resolved = new Set(rows.filter(row => row.status === "CONFIRMED").map(row => row.orderLineId));
  if (rows.some(row => !resolved.has(row.orderLineId))) throw new MerchantActionError("An omitted-goods review was declined or expired. Resolve the order before marking ready.");
}

export async function proposePartialAdjustment(userId: string, bookingId: string, orderLineId: string, quantity: number, reason: string) {
  enabled();
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    const vendor = await tx.vendor.findUnique({ where: { userId } });
    if (!booking || !vendor || booking.vendorId !== vendor.id) throw new MerchantActionError("Order not found", 404);
    if (vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly) throw new MerchantActionError("This merchant cannot fulfil orders", 403);
    await eligible(booking, tx);
    const line = await quantityBudget(bookingId, orderLineId, quantity, tx);
    if (line.vendorId !== vendor.id) throw new MerchantActionError("Order line not found", 404);
    if (await tx.substitutionOffer.findFirst({ where: { orderLineId, state: { in: ["PENDING", "APPROVED"] } } })) throw new MerchantActionError("Resolve the replacement before proposing omitted goods. Approved replacements cannot be omitted using the original SKU.");
    const now = new Date();
    await tx.partialAdjustment.updateMany({ where: { orderLineId, status: "PROPOSED", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
    const existing = await tx.partialAdjustment.findFirst({ where: { orderLineId, status: { in: ACTIVE } } });
    if (existing) {
      if (existing.status === "PROPOSED" && existing.quantity === quantity && existing.reason === reason) return existing;
      throw new MerchantActionError("This line already has an unresolved omission review");
    }
    const adjustment = await tx.partialAdjustment.create({ data: { bookingId, vendorId: vendor.id, orderLineId, quantity, unitCents: line.unitCents, amountCents: line.unitCents * quantity, currency: booking.currency.toLowerCase(), reason, expiresAt: new Date(now.getTime() + 600000) } });
    await recordBookingEvent({ bookingId, event: "PARTIAL_FULFILMENT_PROPOSED", actorType: "MERCHANT", actorId: vendor.id, metadata: { adjustmentId: adjustment.id, orderLineId, quantity, amountCents: adjustment.amountCents, deliveryFeeUnchanged: true, reason } }, tx);
    await notifyCustomer({ userId: booking.userId, bookingId, title: "Store asks about omitted goods", body: "Review the exact missing quantity and goods-only refund in your order. Delivery fees stay unchanged. Nothing is omitted without your approval.", type: "PARTIAL_FULFILMENT_PROPOSED", idempotencyKey: `partial-proposed:${adjustment.id}` }, tx);
    return adjustment;
  });
  scheduleNotificationDelivery(); return result;
}

export async function decidePartialAdjustment(userId: string, bookingId: string, adjustmentId: string, approve: boolean) {
  enabled();
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.userId !== userId) throw new MerchantActionError("Order not found", 404);
    const adjustment = await tx.partialAdjustment.findFirst({ where: { id: adjustmentId, bookingId } });
    if (!adjustment) throw new MerchantActionError("Omission review not found", 404);
    if (approve && ["APPROVED", "PENDING", "CONFIRMED", "FAILED"].includes(adjustment.status) || !approve && adjustment.status === "DECLINED") return adjustment;
    await eligible(booking, tx);
    if (adjustment.status !== "PROPOSED") throw new MerchantActionError("This omission review can no longer be decided");
    if (adjustment.expiresAt <= new Date()) return await tx.partialAdjustment.update({ where: { id: adjustment.id }, data: { status: "EXPIRED" } });
    const vendor = await tx.vendor.findUnique({ where: { id: adjustment.vendorId } });
    if (!vendor || booking.vendorId !== vendor.id || vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly) throw new MerchantActionError("Merchant eligibility changed. Ask an operator to resolve the order.");
    const line = await quantityBudget(bookingId, adjustment.orderLineId, adjustment.quantity, tx, adjustment.id);
    if (line.unitCents !== adjustment.unitCents || adjustment.amountCents !== line.unitCents * adjustment.quantity || booking.currency.toLowerCase() !== adjustment.currency) throw new MerchantActionError("The original price requires reconciliation");
    const decidedAt = new Date();
    const changed = await tx.partialAdjustment.updateMany({ where: { id: adjustment.id, status: "PROPOSED", expiresAt: { gt: decidedAt } }, data: { status: approve ? "APPROVED" : "DECLINED", ...(approve ? { approvedAt: decidedAt, approvedById: userId } : {}) } });
    if (!changed.count) throw new MerchantActionError("This omission review expired before your decision could be recorded.");
    const updated = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustment.id } });
    await recordBookingEvent({ bookingId, event: approve ? "PARTIAL_FULFILMENT_APPROVED" : "PARTIAL_FULFILMENT_DECLINED", actorType: "CUSTOMER", actorId: userId, metadata: { adjustmentId, quantity: adjustment.quantity, amountCents: adjustment.amountCents, deliveryFeeUnchanged: true } }, tx);
    if (approve) {
      const support = await tx.supportCase.create({ data: { id: `partial-refund:${adjustmentId}`, reference: newReference(), bookingId, raisedById: userId, raisedAs: "CUSTOMER", category: "REFUND", severity: "HIGH", subject: "Goods-only partial refund follow-up", messages: { create: { authorId: userId, authorType: "CUSTOMER", body: `I approved omitting ${adjustment.quantity} units of ${line.nameSnapshot}, with a goods-only refund of R ${(adjustment.amountCents / 100).toFixed(2)}. Delivery fees remain unchanged. The refund still needs provider verification.` } } } });
      await recordBookingEvent({ bookingId, event: "SUPPORT_OPENED", actorType: "CUSTOMER", actorId: userId, metadata: { reference: support.reference, reason: "approved goods-only omission", adjustmentId } }, tx);
      const emails = adminEmails(); const operators = await tx.user.findMany({ where: { OR: [{ role: "ADMIN" }, ...(emails.length ? [{ email: { in: emails } }] : [])] }, select: { id: true }, take: 50 });
      await createNotifications(operators.map(row => row.id), { title: "Goods-only refund needs verification", body: `Case ${support.reference}: customer approved omitted goods. Verify the exact provider refund before readiness.`, type: "PARTIAL_REFUND_REQUESTED", data: { bookingId, href: "/admin/support", audience: "OPERATOR" }, idempotencyKey: `partial-approved:${adjustmentId}` }, tx);
    }
    await createNotification({ userId: vendor.userId, title: approve ? "Customer approved omitted goods" : "Customer declined omitted goods", body: approve ? "Keep the order held until the exact goods refund is provider-verified and accounted for. Delivery fees and the original paid receipt are unchanged." : "Do not omit the proposed quantity. Resolve this order with another reviewed option or refund assistance.", type: approve ? "PARTIAL_FULFILMENT_APPROVED" : "PARTIAL_FULFILMENT_DECLINED", data: { bookingId, href: "/merchant", audience: "MERCHANT" }, idempotencyKey: `partial-decided:${adjustmentId}` }, tx);
    await notifyCustomer({ userId, bookingId, title: approve ? "Omitted goods approved — refund pending" : "Omitted goods declined", body: approve ? "Your goods-only refund request is recorded. It is not confirmed until the provider verifies it; the store cannot mark the order ready before that." : "The store has been told not to omit these goods.", type: approve ? "PARTIAL_FULFILMENT_APPROVED" : "PARTIAL_FULFILMENT_DECLINED", idempotencyKey: `partial-decided:${adjustmentId}` }, tx);
    return updated;
  });
  scheduleNotificationDelivery();
  if (approve && ["APPROVED", "PENDING", "FAILED"].includes(result.status)) {
    const { requestPartialRefund } = await import("@/lib/payments");
    await requestPartialRefund(adjustmentId);
  }
  return await prisma.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
}
