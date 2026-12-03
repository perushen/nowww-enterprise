import { commerceTypeForCategory } from "@/lib/commerce-service";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotifications, notifyCustomer, scheduleNotificationDelivery } from "@/lib/notifications";
import { adminEmails } from "@/lib/auth/operator-addresses";

export class InventoryError extends Error {}

/** Engineering stock-hold budget; a merchant count is never inferred from it. */
export function stockReservationSeconds() {
  const seconds = Number(process.env.NOWWW_STOCK_RESERVATION_SECONDS ?? 900);
  if (!Number.isInteger(seconds) || seconds < 60 || seconds > 3600) throw new Error("Stock hold duration must be 60–3600 seconds");
  return seconds;
}

/** The booking and its immutable lines commit with each finite SKU decrement. */
export async function reserveInventory(bookingId: string, items: Array<{ productId: string; quantity: number; name: string; unitCents: number; variantLabel?: string }>, tx: Prisma.TransactionClient, expected: { vendorId: string; type: string }) {
  const products = await tx.product.findMany({ where: { id: { in: items.map(item => item.productId) } }, orderBy: { id: "asc" }, include: { vendor: true } });
  if (products.length !== items.length) throw new InventoryError("A selected SKU is no longer available. Review your basket again.");
  let held = 0;
  const expiresAt = new Date(Date.now() + stockReservationSeconds() * 1000);
  for (const product of products) {
    const item = items.find(row => row.productId === product.id)!;
    const service = commerceTypeForCategory(product.category);
    if (!service || service !== expected.type || product.vendorId !== expected.vendorId || !product.vendor.services.includes(service)) throw new InventoryError("The merchant no longer supports this product service. Review your basket again.");
    if (!product.available || !product.priceConfirmed || product.vendor.approvalStatus !== "APPROVED" || product.vendor.proposalOnly || product.name !== item.name || Math.round(product.price * 100) !== item.unitCents || (product.variantLabel || undefined) !== item.variantLabel) throw new InventoryError("Catalogue changed. Review the updated SKU before ordering.");
    if (product.stockRemaining === null) continue;
    const row = await tx.inventoryReservation.createMany({ data: [{ id: `${bookingId}:stock:${product.id}`, bookingId, productId: product.id, quantity: item.quantity, expiresAt }], skipDuplicates: true });
    if (!row.count) continue;
    const available = await tx.product.updateMany({ where: { id: product.id, vendorId: expected.vendorId, category: product.category, available: true, priceConfirmed: true, price: product.price, name: product.name, variantLabel: product.variantLabel, stockRemaining: { gte: item.quantity }, vendor: { approvalStatus: "APPROVED", proposalOnly: false, services: { has: service } } }, data: { stockRemaining: { decrement: item.quantity } } });
    if (!available.count) throw new InventoryError("A selected SKU no longer has enough stock. Review your basket again.");
    held += item.quantity;
  }
  return held;
}

export async function commitInventoryReservations(bookingId: string, tx: Prisma.TransactionClient) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: { status: true, paymentStatus: true } });
  if (!booking || booking.status === "CANCELLED" || booking.paymentStatus !== "PAID") return 0;
  return (await tx.inventoryReservation.updateMany({ where: { bookingId, state: "HELD" }, data: { state: "COMMITTED" } })).count;
}

/** Only undelivered cancellations restore finite units; provider refunds alone never restock. */
export async function releaseInventoryReservations(bookingId: string, tx: Prisma.TransactionClient, includeCommitted = false) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, select: { status: true, pickupVerified: true, otpVerified: true } });
  if (!booking || booking.status !== "CANCELLED" || booking.pickupVerified || booking.otpVerified) return 0;
  const rows = await tx.inventoryReservation.findMany({ where: { bookingId, state: { in: includeCommitted ? ["HELD", "COMMITTED"] : ["HELD"] } }, orderBy: { productId: "asc" } });
  let released = 0;
  for (const row of rows) {
    const changed = await tx.inventoryReservation.updateMany({ where: { id: row.id, state: row.state }, data: { state: "RELEASED" } });
    if (!changed.count) continue;
    await tx.product.updateMany({ where: { id: row.productId, stockRemaining: { not: null } }, data: { stockRemaining: { increment: row.quantity } } });
    released += row.quantity;
  }
  return released;
}

/** Existing operations maintenance expires unpaid holds without contacting payment providers. */
export async function expireInventoryReservations(now = new Date(), take = 50) {
  const due = await prisma.inventoryReservation.findMany({ where: { state: "HELD", expiresAt: { lte: now } }, select: { bookingId: true }, orderBy: { expiresAt: "asc" }, take });
  let expired = 0;
  for (const bookingId of new Set(due.map(row => row.bookingId))) {
    const changed = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking) return false;
      if (booking.status === "CANCELLED") { await releaseInventoryReservations(bookingId, tx); return false; }
      if (booking.paymentStatus === "PAID") { await commitInventoryReservations(bookingId, tx); return false; }
      if (booking.status !== "PENDING" || booking.merchantStatus !== "AWAITING_PAYMENT" || booking.driverId) return false;
      const activeHold = await tx.inventoryReservation.findFirst({ where: { bookingId, state: "HELD", expiresAt: { lte: now } } });
      if (!activeHold) return false;
      const stopped = await tx.booking.updateMany({ where: { id: bookingId, status: "PENDING", merchantStatus: "AWAITING_PAYMENT", paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] }, driverId: null }, data: { status: "CANCELLED", dispatchReady: false, lifecycleUpdatedAt: now } });
      if (!stopped.count) return false;
      await releaseInventoryReservations(bookingId, tx);
      await recordBookingEvent({ bookingId, event: "CANCELLED", actorType: "SYSTEM", previousState: "PENDING", nextState: "CANCELLED", metadata: { reason: "stock reservation expired", checkoutPending: booking.paymentStatus === "PENDING" } }, tx);
      await notifyCustomer({ userId: booking.userId, bookingId, title: "Stock hold expired", body: "This unpaid order is cancelled because its stock hold expired. Review a new basket to order. Any payment arriving afterward will be reconciled for return.", type: "STOCK_HOLD_EXPIRED", idempotencyKey: `stock-expired:${bookingId}` }, tx);
      if (booking.paymentStatus === "PENDING") {
        const emails = adminEmails();
        const operators = await tx.user.findMany({ where: { OR: [{ role: "ADMIN" }, ...(emails.length ? [{ email: { in: emails } }] : [])] }, select: { id: true }, take: 50 });
        await createNotifications(operators.map(row => row.id), { title: "Checkout stock hold expired", body: "The unpaid order was cancelled and stock released. Reconcile any late provider settlement for refund; do not fulfil this order.", type: "STOCK_HOLD_EXPIRED", data: { bookingId, href: "/admin/payments", audience: "OPERATOR" }, idempotencyKey: `stock-expired:${bookingId}` }, tx);
      }
      return true;
    });
    if (changed) expired++;
  }
  if (expired) scheduleNotificationDelivery();
  return expired;
}

/** Verified omitted goods restore allocated units once with the accounting tx. */
export async function applyConfirmedOmissionStock(adjustmentId: string, tx: Prisma.TransactionClient) {
  const adjustment = await tx.partialAdjustment.findUnique({ where: { id: adjustmentId }, include: { booking: true, orderLine: { include: { substitutionOffers: { where: { state: "APPROVED" }, select: { replacementProductId: true } } } } } });
  if (!adjustment || adjustment.stockReleasedAt) return 0;
  if (adjustment.booking.status === "COMPLETED" || adjustment.booking.pickupVerified || adjustment.booking.otpVerified) throw new Error("Delivered goods cannot be restocked by an omission");
  const productId = adjustment.orderLine.substitutionOffers[0]?.replacementProductId ?? adjustment.orderLine.productId;
  const claimed = await tx.partialAdjustment.updateMany({ where: { id: adjustment.id, stockReleasedAt: null }, data: { stockReleasedAt: new Date() } });
  if (!claimed.count || !productId) return 0;
  const held = await tx.inventoryReservation.findFirst({ where: { bookingId: adjustment.bookingId, productId, state: "COMMITTED" } });
  // Null-stock SKUs have no allocation; cancellation may already have restored
  // the finite row. Both are actual database states, never mock fallbacks.
  if (!held) return 0;
  if (held.quantity < adjustment.quantity) throw new Error("Omitted stock allocation requires reconciliation");
  const remaining = held.quantity - adjustment.quantity;
  const released = await tx.inventoryReservation.updateMany({ where: { id: held.id, state: "COMMITTED", quantity: held.quantity }, data: remaining > 0 ? { quantity: remaining } : { state: "RELEASED" } });
  if (!released.count) throw new Error("Omitted stock allocation changed");
  await tx.product.updateMany({ where: { id: productId, stockRemaining: { not: null } }, data: { stockRemaining: { increment: adjustment.quantity } } });
  return adjustment.quantity;
}
