import type { Booking, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, notifyCustomer, scheduleNotificationDelivery } from "@/lib/notifications";
import { MerchantActionError } from "@/lib/merchant-action-error";
import { commerceType } from "@/lib/agent-commerce";

const ELIGIBLE = (booking: Booking) => booking.paymentStatus === "PAID" && ["PENDING", "PREPARING"].includes(booking.merchantStatus) && !booking.driverId && !booking.pickupVerified && (booking.status === "PENDING" || booking.fulfillment === "collection" && booking.status === "IN_PROGRESS");

/** An unresolved proposed replacement cannot become a ready bag. */
export async function assertSubstitutionsResolved(bookingId: string, tx: Prisma.TransactionClient) {
  const offers = await tx.substitutionOffer.findMany({ where: { bookingId }, select: { orderLineId: true, state: true } });
  const accepted = new Set(offers.filter(row => row.state === "APPROVED").map(row => row.orderLineId));
  if (offers.some(row => !accepted.has(row.orderLineId))) throw new MerchantActionError("A replacement still needs the customer's approval. Resolve it or reject the order before marking ready.");
}

export async function proposeSubstitution(userId: string, bookingId: string, orderLineId: string, replacementProductId: string, reason: string) {
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    const vendor = await tx.vendor.findUnique({ where: { userId } });
    if (!booking || !vendor || booking.vendorId !== vendor.id) throw new MerchantActionError("Order not found", 404);
    if (vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly || !vendor.services.includes(booking.type)) throw new MerchantActionError("This store is not approved to fulfil orders", 403);
    if (!ELIGIBLE(booking)) throw new MerchantActionError("Replacement review is available only before readiness or driver assignment");
    const line = await tx.orderLine.findFirst({ where: { id: orderLineId, bookingId, vendorId: vendor.id } });
    const replacement = await tx.product.findFirst({ where: { id: replacementProductId, vendorId: vendor.id, available: true, priceConfirmed: true } });
    if (!line || !replacement) throw new MerchantActionError("Choose an ordered line and an available SKU from this store", 404);
    if (line.productId === replacement.id) throw new MerchantActionError("Choose a different SKU for the replacement", 400);
    if (commerceType(replacement.category) !== booking.type || Math.round(replacement.price * 100) !== line.unitCents || booking.currency.toLowerCase() !== "zar") throw new MerchantActionError("Only equal-price replacements in the same category and currency are supported. Different prices need a newly reviewed quote and operator refund assistance.", 400);
    if (replacement.stockRemaining !== null && replacement.stockRemaining < line.quantity) throw new MerchantActionError("The replacement does not have enough available units");
    if (await tx.partialAdjustment.findFirst({ where: { orderLineId, status: { in: ["PROPOSED", "APPROVED", "PENDING", "FAILED", "CONFIRMED"] } } })) throw new MerchantActionError("Resolve the omitted-goods review before replacing this line. A line with confirmed omissions cannot be replaced as its original full quantity.");
    const now = new Date();
    await tx.substitutionOffer.updateMany({ where: { orderLineId, state: "PENDING", expiresAt: { lte: now } }, data: { state: "EXPIRED", decidedAt: now } });
    const existing = await tx.substitutionOffer.findFirst({ where: { orderLineId, state: { in: ["PENDING", "APPROVED"] } } });
    if (existing) {
      if (existing.state === "PENDING" && existing.replacementProductId === replacement.id && existing.reason === reason) return existing;
      throw new MerchantActionError("This line already has a pending or approved replacement");
    }
    const offer = await tx.substitutionOffer.create({ data: { bookingId, orderLineId, replacementProductId, nameSnapshot: replacement.name, variantSnapshot: replacement.variantLabel, unitCents: line.unitCents, quantity: line.quantity, currency: booking.currency.toLowerCase(), reason, expiresAt: new Date(now.getTime() + 10 * 60 * 1000) } });
    await recordBookingEvent({ bookingId, event: "SUBSTITUTION_OFFERED", actorType: "MERCHANT", actorId: vendor.id, metadata: { offerId: offer.id, orderLineId, replacementProductId, reason, unitCents: offer.unitCents, quantity: offer.quantity, expiresAt: offer.expiresAt.toISOString() } }, tx);
    await notifyCustomer({ userId: booking.userId, bookingId, title: "Store asks you to review a replacement", body: "A same-price replacement is proposed. Review the exact SKU and quantity in your order. Nothing is substituted until you explicitly approve it.", type: "SUBSTITUTION_OFFERED", idempotencyKey: `substitution-offered:${offer.id}` }, tx);
    return offer;
  });
  scheduleNotificationDelivery(); return result;
}

export async function decideSubstitution(userId: string, bookingId: string, offerId: string, approve: boolean) {
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.userId !== userId) throw new MerchantActionError("Order not found", 404);
    const offer = await tx.substitutionOffer.findFirst({ where: { id: offerId, bookingId }, include: { orderLine: true } });
    if (!offer) throw new MerchantActionError("Replacement not found", 404);
    const expected = approve ? "APPROVED" : "DECLINED";
    if (offer.state === expected) return { state: expected, repeated: true };
    if (!ELIGIBLE(booking) || offer.state !== "PENDING") throw new MerchantActionError("This replacement can no longer be decided");
    const now = new Date();
    if (offer.expiresAt <= now) {
      await tx.substitutionOffer.update({ where: { id: offer.id }, data: { state: "EXPIRED", decidedAt: now } });
      await recordBookingEvent({ bookingId, event: "SUBSTITUTION_EXPIRED", actorType: "SYSTEM", metadata: { offerId } }, tx);
      return { state: "EXPIRED", repeated: false };
    }
    const vendor = booking.vendorId ? await tx.vendor.findUnique({ where: { id: booking.vendorId } }) : null;
    if (!vendor || vendor.approvalStatus !== "APPROVED" || vendor.proposalOnly || !vendor.services.includes(booking.type)) throw new MerchantActionError("The merchant's approval changed. Contact support.");
    if (approve) {
      const product = await tx.product.findFirst({ where: { id: offer.replacementProductId, vendorId: vendor.id, available: true, priceConfirmed: true } });
      if (!product || commerceType(product.category) !== booking.type || product.name !== offer.nameSnapshot || product.variantLabel !== offer.variantSnapshot || Math.round(product.price * 100) !== offer.unitCents || offer.unitCents !== offer.orderLine.unitCents || offer.quantity !== offer.orderLine.quantity || booking.currency.toLowerCase() !== offer.currency) throw new MerchantActionError("The replacement changed. Ask the store for a new reviewed offer.");
      if (product.stockRemaining !== null) {
        const allocated = await tx.product.updateMany({ where: { id: product.id, category: product.category, available: true, priceConfirmed: true, name: offer.nameSnapshot, variantLabel: offer.variantSnapshot, price: product.price, stockRemaining: { gte: offer.quantity }, vendor: { approvalStatus: "APPROVED", proposalOnly: false, services: { has: booking.type } } }, data: { stockRemaining: { decrement: offer.quantity } } });
        if (!allocated.count) throw new MerchantActionError("The replacement no longer has enough stock. Nothing was substituted.");
        const allocatedBefore = await tx.inventoryReservation.findFirst({ where: { bookingId, productId: product.id } });
        if (allocatedBefore) await tx.inventoryReservation.update({ where: { id: allocatedBefore.id }, data: { state: "COMMITTED", quantity: allocatedBefore.state === "COMMITTED" ? allocatedBefore.quantity + offer.quantity : offer.quantity } });
        else await tx.inventoryReservation.create({ data: { id: `${bookingId}:replacement:${offer.id}`, bookingId, productId: product.id, quantity: offer.quantity, state: "COMMITTED", expiresAt: offer.expiresAt } });
      }
      // Restore only the original finite units that were allocated to this
      // undelivered line. Its financial snapshot is never rewritten.
      if (offer.orderLine.productId) {
        const original = await tx.inventoryReservation.findFirst({ where: { bookingId, productId: offer.orderLine.productId, state: "COMMITTED" } });
        if (original) {
          if (original.quantity < offer.quantity) throw new MerchantActionError("The original stock allocation needs reconciliation. Nothing was substituted.");
          const remaining = original.quantity - offer.quantity;
          const released = await tx.inventoryReservation.updateMany({ where: { id: original.id, state: "COMMITTED", quantity: original.quantity }, data: remaining > 0 ? { quantity: remaining } : { state: "RELEASED" } });
          if (!released.count) throw new MerchantActionError("The original stock allocation changed. Retry the review.");
          await tx.product.updateMany({ where: { id: original.productId, stockRemaining: { not: null } }, data: { stockRemaining: { increment: offer.quantity } } });
        }
      }
    }
    // Allocating a scarce SKU can wait on a row lock. Recheck the review's
    // deadline after that wait, before persisting the customer's decision.
    const decisionTime = new Date();
    const decided = await tx.substitutionOffer.updateMany({ where: { id: offer.id, state: "PENDING", expiresAt: { gt: decisionTime } }, data: { state: expected, decidedAt: decisionTime } });
    if (!decided.count) throw new MerchantActionError("This replacement expired while its stock was being checked. Nothing was substituted.");
    await recordBookingEvent({ bookingId, event: approve ? "SUBSTITUTION_ACCEPTED" : "SUBSTITUTION_DECLINED", actorType: "CUSTOMER", actorId: userId, metadata: { offerId, orderLineId: offer.orderLineId, originalProductId: offer.orderLine.productId, replacementProductId: offer.replacementProductId, unitCents: offer.unitCents, quantity: offer.quantity, currency: offer.currency } }, tx);
    await createNotification({ userId: vendor.userId, title: approve ? "Customer approved the replacement" : "Customer declined the replacement", body: approve ? "Prepare only the approved replacement SKU and quantity recorded on the order. The paid amount is unchanged." : "Do not substitute this item. Propose another same-price option or reject the order for refund follow-up.", type: approve ? "SUBSTITUTION_ACCEPTED" : "SUBSTITUTION_DECLINED", data: { bookingId, href: "/merchant", audience: "MERCHANT" }, idempotencyKey: `substitution-decided:${offer.id}` }, tx);
    await notifyCustomer({ userId, bookingId, title: approve ? "Replacement approved" : "Replacement declined", body: approve ? "Your exact approved replacement is recorded separately from the original paid basket. The total is unchanged." : "The store has been told not to substitute this item.", type: approve ? "SUBSTITUTION_ACCEPTED" : "SUBSTITUTION_DECLINED", idempotencyKey: `substitution-decided:${offer.id}` }, tx);
    return { state: expected, repeated: false };
  });
  scheduleNotificationDelivery(); return result;
}
