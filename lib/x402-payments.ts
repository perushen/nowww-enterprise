import { randomBytes } from "node:crypto";
import type { Booking, Prisma, X402Attempt } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { ownedPaymentProvider } from "@/lib/payment-provider-routing";
import { readX402Config, x402EnvironmentAllowed } from "@/lib/x402-config";
import { decodeX402Header, preparePaymentRequired, readX402Terms, settleX402Payment, validatePaymentPayload, verifyX402Payment, x402Digest, X402UnknownSettlement } from "@/lib/x402-protocol";

export class X402PaymentError extends Error {
  constructor(message: string, readonly status = 409) { super(message); this.name = "X402PaymentError"; }
}
const money = (booking: Booking) => booking.totalCents ?? Math.round(booking.total * 100);
const inputJson = (value: unknown) => value as Prisma.InputJsonValue;
const OWNED_SELECT = { vendor: true, paystackAttempt: { select: { id: true } } } as const;
type OwnedBooking = Booking & { vendor: { proposalOnly: boolean; approvalStatus: string } | null; paystackAttempt: { id: string } | null };
function assertOwned(booking: OwnedBooking | null, userId: string): asserts booking is OwnedBooking {
  if (!booking || booking.userId !== userId) throw new X402PaymentError("Order unavailable.", 404);
}
function assertNewPayment(booking: OwnedBooking) {
  if (!booking.aiAgentLog || typeof booking.aiAgentLog !== "object" || Array.isArray(booking.aiAgentLog) || (booking.aiAgentLog as { testMode?: unknown }).testMode !== true) throw new X402PaymentError("Test crypto can pay only an explicitly marked test order.");
  if (["PAID", "REFUNDED"].includes(booking.paymentStatus) || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new X402PaymentError("This order is closed or already paid.");
  const provider = ownedPaymentProvider(booking);
  if (provider && provider !== "x402") throw new X402PaymentError("This order already uses another payment provider. Check its original payment status.");
  if (booking.vendorId && (!booking.vendor || booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED")) throw new X402PaymentError("This merchant cannot accept payments yet.");
  if (booking.currency.toUpperCase() !== "ZAR" || !Number.isSafeInteger(money(booking)) || money(booking) - booking.creditAppliedCents < 100) throw new X402PaymentError("This order has no valid rand payment amount.");
}
export function x402AttemptView(attempt: X402Attempt) {
  const terms = readX402Terms(attempt.terms);
  if (x402Digest(terms) !== attempt.termsDigest || terms.nonce !== attempt.nonce || terms.amountCents !== attempt.amountCents) throw new X402PaymentError("The original test payment needs reconciliation.");
  return { id: attempt.id, status: attempt.status, amountCents: attempt.amountCents, atomicAmount: terms.atomicAmount, asset: terms.requirements.asset, network: terms.requirements.network, payTo: terms.requirements.payTo, expiresAt: attempt.expiresAt.toISOString(), nonce: attempt.nonce, requirements: terms.requirements, required: terms.required, rate: terms.rate, transaction: attempt.transaction, detail: attempt.detail };
}
export async function getX402Payment(bookingId: string, userId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: OWNED_SELECT });
  assertOwned(booking, userId);
  let attempt = await prisma.x402Attempt.findUnique({ where: { bookingId } });
  if (attempt && attempt.userId !== userId) throw new X402PaymentError("Order unavailable.", 404);
  if (attempt?.status === "SETTLED" && x402EnvironmentAllowed()) {
    await finalizeX402Settlement(attempt);
    attempt = await prisma.x402Attempt.findUnique({ where: { bookingId } });
  }
  const readiness = readX402Config();
  const provider = ownedPaymentProvider(booking);
  const testOrder = booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog) && (booking.aiAgentLog as { testMode?: unknown }).testMode === true;
  const available = Boolean(readiness.available && testOrder && (!provider || provider === "x402") && !["SETTLED", "PAID"].includes(attempt?.status ?? "") && !["PAID", "REFUNDED"].includes(booking.paymentStatus) && !["CANCELLED", "COMPLETED"].includes(booking.status));
  return { bookingId, amountCents: attempt?.amountCents ?? money(booking) - booking.creditAppliedCents, currency: "ZAR", mode: "test", available, reason: !readiness.available ? readiness.reason : !testOrder ? "Test crypto can pay only an explicitly marked test order." : provider && provider !== "x402" ? "This order already uses another payment provider." : undefined, attempt: attempt ? x402AttemptView(attempt) : null };
}

/** Provider ownership, frozen conversion, nonce and initiation audit commit before wallet signing. */
export async function prepareX402Payment(bookingId: string, userId: string) {
  const readiness = readX402Config();
  if (!readiness.available) throw new X402PaymentError(readiness.reason, 503);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: OWNED_SELECT });
    assertOwned(booking, userId);
    const prior = await tx.x402Attempt.findUnique({ where: { bookingId } });
    if (prior) {
      if (prior.userId !== userId || booking.paymentProvider !== "x402") throw new X402PaymentError("The original test payment needs reconciliation.");
      return;
    }
    assertNewPayment(booking);
    const amountCents = money(booking) - booking.creditAppliedCents;
    const nonce = `0x${randomBytes(32).toString("hex")}`;
    const terms = preparePaymentRequired({ resourceUrl: `${readiness.config.origin}/api/checkout/x402?bookingId=${encodeURIComponent(bookingId)}`, amountCents, nonce, expiresAt: new Date(Date.now() + 120_000) }, readiness.config);
    const claimed = await tx.booking.updateMany({ where: { id: booking.id, userId, paymentProvider: null, stripeSessionId: null, stripePaymentIntentId: null, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] }, status: { notIn: ["CANCELLED", "COMPLETED"] }, totalCents: booking.totalCents, creditAppliedCents: booking.creditAppliedCents }, data: { paymentProvider: "x402", paymentStatus: "PENDING" } });
    if (!claimed.count) throw new X402PaymentError("Order changed. Refresh its payment status before continuing.");
    await tx.x402Attempt.create({ data: { bookingId, userId, amountCents, totalCents: money(booking), creditCents: booking.creditAppliedCents, mode: "test", status: "PREPARED", currency: "ZAR", nonce, terms: inputJson(terms), termsDigest: x402Digest(terms), expiresAt: new Date(terms.expiresAt) } });
    await recordBookingEvent({ bookingId, event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: userId, metadata: { provider: "x402", mode: "test", amountCents, currency: "ZAR" } }, tx);
  }, { maxWait: 10_000, timeout: 15_000 });
  return getX402Payment(bookingId, userId);
}

async function recordX402Exception(attempt: X402Attempt, status: "UNKNOWN" | "REJECTED", detail: string, pending?: X402UnknownSettlement["evidence"]) {
  await prisma.$transaction(async tx => {
    await tx.x402Attempt.updateMany({ where: { id: attempt.id, status: { in: ["VERIFYING", "SETTLING"] }, proofDigest: attempt.proofDigest }, data: { status, detail, ...(pending ? { transaction: pending.transaction, receipt: inputJson(pending) } : {}) } });
    await tx.paymentEvent.upsert({ where: { providerEventId: `x402:review:${attempt.id}` }, create: { provider: "x402", providerEventId: `x402:review:${attempt.id}`, bookingId: attempt.bookingId, amountCents: attempt.amountCents, currency: "zar", type: "test-payment.exception", status: "NEEDS_REVIEW", detail }, update: { detail, status: "NEEDS_REVIEW" } });
  });
}

/** May be retried from a durable receipt; it never calls verify/settle or moves funds. */
export async function finalizeX402Settlement(attempt: X402Attempt) {
  if (!x402EnvironmentAllowed()) throw new X402PaymentError("Test settlements cannot be finalized in this environment.");
  const { markBookingPaid } = await import("@/lib/payments");
  if (!attempt.transaction || !["SETTLED", "PAID"].includes(attempt.status)) throw new X402PaymentError("Test payment settlement is not confirmed.");
  await markBookingPaid({ bookingId: attempt.bookingId, mode: "x402", provider: "x402", chargedCents: attempt.amountCents, x402Settlement: { attemptId: attempt.id, transaction: attempt.transaction } });
}

export async function assertX402Settlement(tx: Prisma.TransactionClient, booking: Booking, evidence: { attemptId: string; transaction: string } | undefined, chargedCents: number | undefined) {
  if (!x402EnvironmentAllowed() || !booking.aiAgentLog || typeof booking.aiAgentLog !== "object" || Array.isArray(booking.aiAgentLog) || (booking.aiAgentLog as { testMode?: unknown }).testMode !== true) throw new X402PaymentError("Test settlements require an isolated test order and environment.");
  if (!evidence) throw new X402PaymentError("An owned test settlement is required.");
  const attempt = await tx.x402Attempt.findUnique({ where: { id: evidence.attemptId } });
  if (!attempt || attempt.bookingId !== booking.id || attempt.userId !== booking.userId || attempt.mode !== "test" || !["SETTLED", "PAID"].includes(attempt.status) || attempt.transaction !== evidence.transaction || booking.paymentProvider !== "x402" || booking.stripeSessionId || booking.stripePaymentIntentId || await tx.paystackAttempt.findUnique({ where: { bookingId: booking.id }, select: { id: true } }) || attempt.amountCents !== chargedCents || attempt.currency !== booking.currency.toUpperCase()) throw new X402PaymentError("Test settlement ownership does not match this order.");
  const terms = readX402Terms(attempt.terms);
  const receipt = attempt.receipt as { success?: unknown; transaction?: unknown; network?: unknown; payer?: unknown; amount?: unknown } | null;
  if (x402Digest(terms) !== attempt.termsDigest || terms.nonce !== attempt.nonce || terms.amountCents !== attempt.amountCents || !attempt.proofDigest || !receipt || receipt.success !== true || receipt.transaction !== attempt.transaction || receipt.network !== terms.requirements.network || receipt.payer !== attempt.payer || receipt.amount !== terms.atomicAmount || !/^0x[0-9a-f]{64}$/.test(attempt.transaction || "") || booking.status !== "CANCELLED" && (money(booking) !== attempt.totalCents || booking.creditAppliedCents !== attempt.creditCents || money(booking) - booking.creditAppliedCents !== attempt.amountCents)) throw new X402PaymentError("The original test settlement needs reconciliation.");
  await tx.x402Attempt.update({ where: { id: attempt.id }, data: { status: "PAID", detail: booking.status === "CANCELLED" ? "Test payment arrived after cancellation; a separate test-token refund requires operator review." : null } });
  await tx.paymentEvent.upsert({ where: { providerEventId: `x402:charge:${attempt.id}` }, create: { provider: "x402", providerEventId: `x402:charge:${attempt.id}`, bookingId: booking.id, type: "test-payment.settled", status: "PROCESSED", amountCents: attempt.amountCents, currency: "zar", paymentIntentId: attempt.transaction, processedAt: new Date() }, update: { status: "PROCESSED", processedAt: new Date() } });
  await tx.paymentEvent.updateMany({ where: { providerEventId: `x402:review:${attempt.id}` }, data: { status: "IGNORED", detail: "Original test settlement finalized from its durable receipt.", processedAt: new Date() } });
}

export async function submitX402Payment(bookingId: string, userId: string, header: string) {
  if (!x402EnvironmentAllowed()) throw new X402PaymentError("Test crypto payments are unavailable in this environment.", 503);
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: OWNED_SELECT });
  assertOwned(booking, userId);
  let attempt = await prisma.x402Attempt.findUnique({ where: { bookingId } });
  if (!attempt || attempt.userId !== userId || booking.paymentProvider !== "x402") throw new X402PaymentError("Review this order's original test payment first.");
  // An interrupted caller recovers status, never creates another authorization or settlement.
  if (attempt.status !== "PREPARED") return getX402Payment(bookingId, userId);
  const readiness = readX402Config();
  if (!readiness.available) throw new X402PaymentError(readiness.reason, 503);
  assertNewPayment(booking);
  const terms = readX402Terms(attempt.terms);
  if (x402Digest(terms) !== attempt.termsDigest || terms.nonce !== attempt.nonce || terms.amountCents !== attempt.amountCents || attempt.totalCents !== money(booking) || attempt.creditCents !== booking.creditAppliedCents) throw new X402PaymentError("This order changed after the test payment review.");
  let checked;
  try { checked = await validatePaymentPayload(decodeX402Header(header), terms); }
  catch { throw new X402PaymentError("The signed test payment does not match this review.", 400); }
  const claimed = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const current = await tx.booking.findUnique({ where: { id: bookingId }, include: OWNED_SELECT });
    assertOwned(current, userId); assertNewPayment(current);
    if (money(current) !== attempt!.totalCents || current.creditAppliedCents !== attempt!.creditCents) throw new X402PaymentError("This order changed after the test payment review.");
    const claim = await tx.x402Attempt.updateMany({ where: { id: attempt!.id, userId, status: "PREPARED", proofDigest: null, expiresAt: { gt: new Date() }, termsDigest: x402Digest(terms) }, data: { status: "VERIFYING", proofDigest: checked.proofDigest, payer: checked.payer } });
    if (claim.count) await tx.paymentEvent.create({ data: { provider: "x402", providerEventId: `x402:review:${attempt!.id}`, bookingId, amountCents: attempt!.amountCents, currency: "zar", type: "test-payment.processing", status: "RECEIVED", detail: "Original test payment is processing. A delayed result requires review; do not submit another payment." } });
    return claim;
  });
  if (!claimed.count) return getX402Payment(bookingId, userId);
  attempt = await prisma.x402Attempt.findUniqueOrThrow({ where: { id: attempt.id } });
  try {
    if (!await verifyX402Payment(checked, terms, readiness.config)) {
      await recordX402Exception(attempt, "REJECTED", "The test payment authorization was rejected. No settlement was requested.");
      return getX402Payment(bookingId, userId);
    }
    const settleClaim = await prisma.x402Attempt.updateMany({ where: { id: attempt.id, status: "VERIFYING", proofDigest: checked.proofDigest }, data: { status: "SETTLING" } });
    if (!settleClaim.count) return getX402Payment(bookingId, userId);
    const receipt = await settleX402Payment(checked, terms, readiness.config);
    // Persist receipt BEFORE accounting: a later local failure can retry only the local commit.
    await prisma.x402Attempt.update({ where: { id: attempt.id }, data: { status: "SETTLED", transaction: receipt.transaction, receipt: inputJson(receipt), detail: null } });
  } catch (error) {
    await recordX402Exception(attempt, "UNKNOWN", "The original test payment result is unconfirmed. Do not sign or pay again; check this status and contact support.", error instanceof X402UnknownSettlement ? error.evidence : undefined);
    return getX402Payment(bookingId, userId);
  }
  return getX402Payment(bookingId, userId);
}

export async function recordX402RefundReview(bookingId: string) {
  const attempt = await prisma.x402Attempt.findUnique({ where: { bookingId } });
  if (!attempt) throw new X402PaymentError("Original test payment reference unavailable.");
  const detail = "Test-token refunds require a separately reviewed transfer to the original payer. No refund has been sent.";
  await prisma.$transaction(async tx => {
    await tx.paymentEvent.upsert({ where: { providerEventId: `x402:refund:${attempt.id}` }, create: { provider: "x402", providerEventId: `x402:refund:${attempt.id}`, bookingId, type: "test-refund.required", status: "NEEDS_REVIEW", amountCents: attempt.amountCents, currency: "zar", detail }, update: { detail, status: "NEEDS_REVIEW" } });
    const prior = await tx.bookingEvent.findFirst({ where: { bookingId, event: "REFUND_FAILED", metadata: { path: ["provider"], equals: "x402" } } });
    if (!prior) await recordBookingEvent({ bookingId, event: "REFUND_FAILED", actorType: "SYSTEM", metadata: { provider: "x402", mode: "test", reason: detail } }, tx);
  });
  return false;
}
