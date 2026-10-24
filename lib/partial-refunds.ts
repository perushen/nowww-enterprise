import type { Booking, PartialAdjustment, Prisma } from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { hasPaystack, hasStripe } from "@/lib/env";
import { expectedStripeChargeCents, PaymentMismatchError } from "@/lib/payments";
import { paystackRequest, type PaystackRefund } from "@/lib/paystack";
import { postGoodsPartialRefund } from "@/lib/ledger";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification, notifyCustomer, notifyOperators, scheduleNotificationDelivery } from "@/lib/notifications";

type RefundFact = { provider: "stripe" | "paystack"; id: string; amountCents: number; currency: string; status: string; paymentId: string; mode?: string };
const recoverable = ["APPROVED", "PENDING", "FAILED"];

/** Recheck the consent against immutable lines, never a merchant-supplied total. */
async function approved(adjustment: PartialAdjustment, booking: Booking, tx: Prisma.TransactionClient, confirming = false) {
  if (!adjustment.approvedAt || adjustment.approvedById !== booking.userId || !recoverable.includes(adjustment.status) ||
    booking.paymentStatus !== "PAID" || booking.vendorId !== adjustment.vendorId || booking.driverId || booking.pickupVerified || booking.otpVerified ||
    !(booking.status === "PENDING" || booking.fulfillment === "collection" && booking.status === "IN_PROGRESS" || confirming && booking.status === "CANCELLED") ||
    !( ["PENDING", "PREPARING"].includes(booking.merchantStatus) || confirming && booking.status === "CANCELLED") || booking.creditAppliedCents !== 0 ||
    adjustment.currency.toLowerCase() !== booking.currency.toLowerCase()) throw new PaymentMismatchError("Goods refund is outside the approved pre-handover policy");
  const redemption = await tx.rewardEntry.findFirst({ where: { bookingId: booking.id, kind: "REDEMPTION", status: { in: ["RESERVED", "POSTED"] } } });
  if (redemption) throw new PaymentMismatchError("Credit-bearing partial refunds require an operator policy decision");
  const lines = await tx.orderLine.findMany({ where: { bookingId: booking.id } });
  const line = lines.find(item => item.id === adjustment.orderLineId);
  if (!line || line.vendorId !== adjustment.vendorId || line.unitCents !== adjustment.unitCents || line.lineTotalCents !== line.unitCents * line.quantity ||
    !Number.isSafeInteger(adjustment.quantity) || adjustment.quantity <= 0 || !Number.isSafeInteger(adjustment.amountCents) || adjustment.amountCents <= 0 ||
    adjustment.amountCents !== line.unitCents * adjustment.quantity) throw new PaymentMismatchError("Goods refund does not match the original line");
  const confirmed = await tx.partialAdjustment.findMany({ where: { bookingId: booking.id, status: "CONFIRMED" } });
  const priorQuantity = confirmed.filter(item => item.orderLineId === line.id).reduce((sum, item) => sum + item.quantity, 0);
  const totalRemaining = lines.reduce((sum, item) => sum + item.quantity, 0) - confirmed.reduce((sum, item) => sum + item.quantity, 0) - adjustment.quantity;
  if (priorQuantity + adjustment.quantity > line.quantity || totalRemaining < 1) throw new PaymentMismatchError("At least one original goods unit must remain");
  const charge = await tx.ledgerEntry.findUnique({ where: { reference: `${booking.id}:charge` } });
  if (!charge || charge.currency !== booking.currency || charge.amountCents !== (booking.totalCents ?? Math.round(booking.total * 100))) throw new PaymentMismatchError("Goods refund has no exact original payment allocation");
  return { charge, confirmed };
}

async function verifyFact(adjustment: PartialAdjustment, booking: Booking, fact: RefundFact, tx: Prisma.TransactionClient) {
  if (!fact.id || !Number.isSafeInteger(fact.amountCents) || fact.amountCents !== adjustment.amountCents || fact.currency.toLowerCase() !== adjustment.currency.toLowerCase() ||
    (adjustment.provider && adjustment.provider !== fact.provider) || (adjustment.providerRefundId && adjustment.providerRefundId !== fact.id)) throw new PaymentMismatchError("Provider refund does not match the approved goods adjustment");
  if (fact.provider === "stripe") {
    if (booking.paymentProvider && booking.paymentProvider !== "stripe" || !booking.stripePaymentIntentId || booking.stripePaymentIntentId !== fact.paymentId ||
      await expectedStripeChargeCents(booking, tx) !== (booking.totalCents ?? Math.round(booking.total * 100))) throw new PaymentMismatchError("Goods refund has no owned original Stripe checkout");
  } else {
    const attempt = await tx.paystackAttempt.findUnique({ where: { bookingId: booking.id } });
    if (booking.paymentProvider !== "paystack" || !attempt || !attempt.transactionId || attempt.transactionId !== fact.paymentId || attempt.mode !== fact.mode ||
      attempt.currency.toLowerCase() !== fact.currency.toLowerCase() || attempt.amountCents !== (booking.totalCents ?? Math.round(booking.total * 100))) throw new PaymentMismatchError("Goods refund has no owned original Paystack transaction");
  }
}

/** Provider handles survive an accounting outage, so recovery retrieves the same refund. */
async function remember(adjustmentId: string, fact: RefundFact) {
  return prisma.$transaction(async tx => {
    const before = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${before.bookingId} FOR UPDATE`;
    const adjustment = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: adjustment.bookingId } });
    await verifyFact(adjustment, booking, fact, tx);
    if (adjustment.status === "CONFIRMED") return;
    await approved(adjustment, booking, tx, true);
    await tx.partialAdjustment.update({ where: { id: adjustmentId }, data: { status: "PENDING", provider: fact.provider, providerRefundId: fact.id, providerStatus: fact.status } });
    if (adjustment.providerRefundId !== fact.id || adjustment.providerStatus !== fact.status) await recordBookingEvent({ bookingId: booking.id, event: "PARTIAL_REFUND_PROVIDER_CONFIRMED", actorType: "PROVIDER", actorId: fact.id, metadata: { adjustmentId, provider: fact.provider, amountCents: fact.amountCents, currency: fact.currency, providerStatus: fact.status } }, tx);
  });
}

export async function confirmGoodsPartialRefund(adjustmentId: string, fact: RefundFact) {
  if (!(fact.provider === "stripe" ? fact.status === "succeeded" : fact.status === "processed")) throw new PaymentMismatchError("Goods refund is not provider-confirmed");
  await remember(adjustmentId, fact);
  const { applyConfirmedOmissionStock } = await import("@/lib/inventory");
  const result = await prisma.$transaction(async tx => {
    const before = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${before.bookingId} FOR UPDATE`;
    const adjustment = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: adjustment.bookingId } });
    await verifyFact(adjustment, booking, fact, tx);
    if (adjustment.status === "CONFIRMED") return true;
    await approved(adjustment, booking, tx, true);
    await postGoodsPartialRefund({ bookingId: booking.id, adjustmentId, vendorId: adjustment.vendorId, amountCents: adjustment.amountCents, currency: booking.currency }, tx);
    await tx.partialAdjustment.update({ where: { id: adjustmentId }, data: { status: "CONFIRMED", providerStatus: fact.status } });
    await applyConfirmedOmissionStock(adjustmentId, tx);
    await recordBookingEvent({ bookingId: booking.id, event: "PARTIAL_REFUND_CONFIRMED", actorType: "PROVIDER", actorId: fact.id, metadata: { adjustmentId, amountCents: fact.amountCents, currency: fact.currency, deliveryFeeUnchanged: true } }, tx);
    await notifyCustomer({ userId: booking.userId, bookingId: booking.id, title: "Goods refund confirmed", body: `R ${(fact.amountCents / 100).toFixed(2)} for the goods you approved removing has been refunded. Your delivery fee is unchanged.`, type: "PARTIAL_REFUND", idempotencyKey: `partial:${adjustmentId}:confirmed:customer` }, tx);
    const vendor = await tx.vendor.findUniqueOrThrow({ where: { id: adjustment.vendorId }, select: { userId: true } });
    await createNotification({ userId: vendor.userId, title: "Goods adjustment confirmed", body: "The approved goods refund is confirmed. Prepare the remaining agreed items; delivery fees are unchanged.", type: "PARTIAL_REFUND", idempotencyKey: `partial:${adjustmentId}:confirmed:merchant`, data: { bookingId: booking.id, href: "/merchant", audience: "MERCHANT" } }, tx);
    await tx.supportCase.updateMany({ where: { id: `partial-refund:${adjustmentId}`, status: { notIn: ["RESOLVED", "CLOSED"] } }, data: { status: "RESOLVED", resolution: "Exact approved goods refund verified and ledger adjustment committed", resolvedAt: new Date() } });
    return true;
  }, { maxWait: 10_000, timeout: 15_000 });
  scheduleNotificationDelivery();
  return result;
}

async function fail(adjustmentId: string) {
  await prisma.$transaction(async tx => {
    const before = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${before.bookingId} FOR UPDATE`;
    const adjustment = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
    if (adjustment.status === "CONFIRMED") return;
    const booking = await tx.booking.findUniqueOrThrow({ where: { id: adjustment.bookingId } });
    await tx.partialAdjustment.update({ where: { id: adjustmentId }, data: { status: "FAILED" } });
    await tx.supportCase.upsert({ where: { id: `partial-refund:${adjustmentId}` }, create: { id: `partial-refund:${adjustmentId}`, reference: `PARTIAL-${adjustmentId}`, bookingId: booking.id, raisedById: booking.userId, raisedAs: "CUSTOMER", category: "REFUND", severity: "HIGH", subject: "Approved goods refund requires reconciliation" }, update: { status: "OPEN", resolvedAt: null, resolution: null } });
    if (adjustment.status !== "FAILED") await recordBookingEvent({ bookingId: booking.id, event: "PARTIAL_REFUND_FAILED", actorType: "SYSTEM", metadata: { adjustmentId, reason: "The approved provider refund or its accounting is not yet confirmed" } }, tx);
    await notifyCustomer({ userId: booking.userId, bookingId: booking.id, title: "Goods refund being checked", body: "We are checking your approved goods refund. The store must wait for confirmation before preparing the adjusted order. Your delivery fee is unchanged.", type: "PARTIAL_REFUND", idempotencyKey: `partial:${adjustmentId}:pending:customer` }, tx);
    await notifyOperators({ title: "Goods refund requires reconciliation", body: "An approved goods refund is awaiting exact provider and ledger confirmation. Merchant readiness is blocked.", type: "PARTIAL_REFUND", idempotencyKey: `partial:${adjustmentId}:pending:operator`, data: { bookingId: booking.id, adjustmentId, href: "/admin" } }, tx);
  });
  scheduleNotificationDelivery();
}

function stripeFact(refund: Stripe.Refund): RefundFact {
  return { provider: "stripe", id: refund.id, amountCents: refund.amount, currency: refund.currency, status: refund.status || "pending", paymentId: typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id || "" };
}
function paystackFact(refund: PaystackRefund): RefundFact {
  return { provider: "paystack", id: String(refund.id), amountCents: refund.amount, currency: refund.currency, status: refund.status, mode: refund.domain, paymentId: String(typeof refund.transaction === "object" ? refund.transaction.id : refund.transaction) };
}

/** Called only after durable customer consent, or by the existing authorized recovery worker. */
export async function requestPartialRefund(adjustmentId: string) {
  try {
    const owned = await prisma.$transaction(async tx => {
      const before = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${before.bookingId} FOR UPDATE`;
      const adjustment = await tx.partialAdjustment.findUniqueOrThrow({ where: { id: adjustmentId } });
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: adjustment.bookingId } });
      if (adjustment.status === "CONFIRMED") return { adjustment, booking, send: false };
      await approved(adjustment, booking, tx, !!adjustment.providerRefundId || !!adjustment.providerStatus);
      if (booking.paymentProvider !== "stripe" && booking.paymentProvider !== "paystack") throw new PaymentMismatchError("Goods refund requires an owned live-provider payment");
      if (booking.paymentProvider === "stripe" && (!booking.stripePaymentIntentId || !booking.stripeSessionId || await expectedStripeChargeCents(booking, tx) !== (booking.totalCents ?? Math.round(booking.total * 100)))) throw new PaymentMismatchError("Goods refund has no owned original Stripe checkout");
      const send = !adjustment.providerStatus && !adjustment.providerRefundId;
      await tx.partialAdjustment.update({ where: { id: adjustmentId }, data: { status: "PENDING", provider: booking.paymentProvider === "paystack" ? "paystack" : "stripe", ...(send ? { providerStatus: "requesting" } : {}) } });
      return { adjustment, booking, send };
    });
    if (owned.adjustment.status === "CONFIRMED") return true;
    let fact: RefundFact;
    if (owned.booking.paymentProvider === "paystack") {
      if (!hasPaystack()) throw new Error("Paystack configuration is pending");
      const attempt = await prisma.paystackAttempt.findUniqueOrThrow({ where: { bookingId: owned.booking.id } });
      if (!attempt.transactionId || attempt.amountCents !== (owned.booking.totalCents ?? Math.round(owned.booking.total * 100)) || attempt.currency.toLowerCase() !== owned.adjustment.currency.toLowerCase()) throw new PaymentMismatchError("No owned original Paystack transaction");
      let refund: PaystackRefund;
      if (owned.adjustment.providerRefundId) refund = await paystackRequest<PaystackRefund>(`/refund/${encodeURIComponent(owned.adjustment.providerRefundId)}`);
      else if (owned.send) refund = await paystackRequest<PaystackRefund>("/refund", { transaction: attempt.transactionId, amount: owned.adjustment.amountCents, currency: attempt.currency, merchant_note: `NOWWW partial ${adjustmentId}` });
      else {
        const refunds = await paystackRequest<Array<PaystackRefund & { merchant_note?: string }>>(`/refund?transaction=${encodeURIComponent(attempt.transactionId)}&perPage=100`);
        const matches = refunds.filter(item => item.merchant_note === `NOWWW partial ${adjustmentId}` && item.amount === owned.adjustment.amountCents && item.currency.toLowerCase() === owned.adjustment.currency.toLowerCase() && item.domain === attempt.mode && String(typeof item.transaction === "object" ? item.transaction.id : item.transaction) === attempt.transactionId);
        if (matches.length !== 1) throw new PaymentMismatchError("Uncertain goods refund requires exact provider reconciliation");
        refund = matches[0];
      }
      fact = paystackFact(refund);
    } else {
      if (!hasStripe() || !owned.booking.stripePaymentIntentId) throw new Error("Stripe configuration is pending");
      const refund = owned.adjustment.providerRefundId ? await getStripe().refunds.retrieve(owned.adjustment.providerRefundId) : await getStripe().refunds.create({ payment_intent: owned.booking.stripePaymentIntentId, amount: owned.adjustment.amountCents, metadata: { partialAdjustmentId: adjustmentId, bookingId: owned.booking.id } }, { idempotencyKey: `partial:${adjustmentId}` });
      fact = stripeFact(refund);
    }
    await remember(adjustmentId, fact);
    if (fact.provider === "stripe" ? fact.status === "succeeded" : fact.status === "processed") return await confirmGoodsPartialRefund(adjustmentId, fact);
  } catch {
    // The provider handle, if received, remains on the adjustment. Recovery
    // retrieves it; uncertainty never licenses another Paystack POST.
  }
  await fail(adjustmentId);
  return false;
}

/** A cumulative Stripe charge event is correlated by refund id, never treated as a delta. */
export async function reconcileStripeGoodsRefund(bookingId: string, paymentIntentId: string, refunds: Stripe.Refund[]) {
  let matched = false;
  for (const refund of refunds) {
    const adjustment = await prisma.partialAdjustment.findFirst({ where: { bookingId, provider: "stripe", providerRefundId: refund.id } });
    if (!adjustment) continue;
    const fact = stripeFact(refund);
    if (fact.paymentId !== paymentIntentId) throw new PaymentMismatchError("Partial refund belongs to another payment");
    await confirmGoodsPartialRefund(adjustment.id, fact);
    matched = true;
  }
  return matched;
}

export async function reconcilePaystackGoodsRefund(bookingId: string, refund: PaystackRefund): Promise<boolean | null> {
  let adjustment = await prisma.partialAdjustment.findFirst({ where: { bookingId, provider: "paystack", providerRefundId: String(refund.id) } });
  const note = (refund as PaystackRefund & { merchant_note?: string }).merchant_note;
  if (!adjustment && typeof note === "string" && note.startsWith("NOWWW partial ")) adjustment = await prisma.partialAdjustment.findFirst({ where: { id: note.slice("NOWWW partial ".length), bookingId, status: { in: recoverable }, approvedAt: { not: null } } });
  if (!adjustment) return null;
  const fact = paystackFact(refund);
  await remember(adjustment.id, fact);
  return fact.status === "processed" ? confirmGoodsPartialRefund(adjustment.id, fact) : false;
}

export async function retryStuckPartialRefunds(take = 20) {
  const candidates = await prisma.partialAdjustment.findMany({ where: { status: { in: recoverable }, approvedAt: { not: null } }, orderBy: { createdAt: "asc" }, take, select: { id: true } });
  let recovered = 0;
  for (const candidate of candidates) if (await requestPartialRefund(candidate.id)) recovered++;
  return { retried: candidates.length, recovered };
}
