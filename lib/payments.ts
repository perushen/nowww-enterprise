import { createHash } from "node:crypto";
import type { Booking, Prisma } from "@prisma/client";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { appUrl, hasStripe, hasPaystack, paymentProvider } from "@/lib/env";
import { logError } from "@/lib/observability";

export type PaymentProvider = "stripe" | "paystack" | "demo" | "auto";

export async function requestPartialRefund(adjustmentId: string) {
  return (await import("@/lib/partial-refunds")).requestPartialRefund(adjustmentId);
}

/** Unresolved goods refunds must be reconciled before asking for the remaining full refund. */
export async function assertNoPendingPartialRefunds(bookingId: string) {
  if (await prisma.partialAdjustment.findFirst({ where: { bookingId, status: { in: ["APPROVED", "PENDING", "FAILED"] } }, select: { id: true } })) throw new PaymentMismatchError("An approved goods refund must be reconciled before the remaining full refund");
}

function mergeAgentLog(
  existing: unknown,
  patch: Record<string, unknown>,
): object {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  return { ...base, ...patch };
}

export function availablePaymentProviders(): Array<"stripe" | "paystack" | "demo"> {
  const list: Array<"stripe" | "paystack" | "demo"> = [];
  if (paymentProvider() === "paystack") { if (hasPaystack()) list.push("paystack"); }
  else if (hasStripe()) list.push("stripe");
  if (isLocalDemoAllowed()) list.push("demo");
  return list;
}

export function resolveProvider(
  requested?: string | null,
): "stripe" | "paystack" | "demo" {
  const r = (requested || "auto").toLowerCase();
  const available = availablePaymentProviders();
  if (r === "auto" && available.length) return available[0];
  if ((r === "stripe" || r === "paystack" || r === "demo") && available.includes(r)) return r;
  throw new Error("Payment provider unavailable");
}

type StripeCheckoutSnapshot = {
  claimId: string; amountCents: number; creditCents: number; totalCents: number;
  currency: string; userId: string; sessionId: string | null;
};
function stripeCheckoutSnapshot(booking: Booking): StripeCheckoutSnapshot | null {
  const log = booking.aiAgentLog as Record<string, unknown> | null;
  const raw = log?.stripeCheckout;
  if (raw === undefined) return null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new PaymentMismatchError("Checkout snapshot requires reconciliation");
  const snapshot = raw as StripeCheckoutSnapshot;
  const total = booking.totalCents ?? Math.round(booking.total * 100);
  if (typeof snapshot.claimId !== "string" || !snapshot.claimId || snapshot.userId !== booking.userId ||
    snapshot.currency !== booking.currency.toLowerCase() || snapshot.totalCents !== total ||
    !Number.isSafeInteger(snapshot.amountCents) || snapshot.amountCents <= 0 ||
    !Number.isSafeInteger(snapshot.creditCents) || snapshot.creditCents < 0 ||
    snapshot.amountCents + snapshot.creditCents !== total ||
    (snapshot.sessionId !== null && typeof snapshot.sessionId !== "string")) throw new PaymentMismatchError("Checkout snapshot requires reconciliation");
  return snapshot;
}

/** The amount owned by the original checkout, unaffected by credit release. */
export async function expectedStripeChargeCents(booking: Booking, db: Prisma.TransactionClient = prisma) {
  const snapshot = stripeCheckoutSnapshot(booking);
  if (snapshot) return snapshot.amountCents;
  if (booking.status !== "CANCELLED") {
    const { amountDueCents } = await import("@/lib/rewards/redemption");
    return amountDueCents(booking);
  }
  // Historical sessions have no claim snapshot. Their server-written initiated
  // event is the only accepted frozen amount; released credit is never guessed.
  if (!booking.stripeSessionId) throw new PaymentMismatchError("Cancelled checkout has no owned payment snapshot");
  const initiated = await db.bookingEvent.findFirst({
    where: { bookingId: booking.id, event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: booking.userId,
      metadata: { path: ["sessionId"], equals: booking.stripeSessionId } },
    orderBy: { createdAt: "desc" },
  });
  const fact = initiated?.metadata as { sessionId?: string; amountCents?: number; currency?: string } | null;
  if (!fact || fact.sessionId !== booking.stripeSessionId || fact.currency !== booking.currency.toLowerCase() ||
    !Number.isSafeInteger(fact.amountCents) || fact.amountCents! <= 0 || fact.amountCents! > (booking.totalCents ?? Math.round(booking.total * 100))) throw new PaymentMismatchError("Cancelled checkout has no owned payment snapshot");
  return fact.amountCents!;
}

/** Provider truth becomes visible only with its accounting, history and outbox. */
export async function markBookingPaid(opts: {
  bookingId: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string | null;
  stripeCheckoutClaimId?: string;
  mode: "demo" | "stripe" | "webhook" | "proposal" | "paystack" | "x402" | "x402-mainnet";
  provider?: string;
  /** Amount from the validated provider transaction, never a client total. */
  chargedCents?: number;
  /** Validated Paystack ownership, persisted with the settlement. */
  paystackTransaction?: { reference: string; transactionId: string };
  x402Settlement?: { attemptId: string; transaction: string };
  x402MainnetSettlement?: { intentId: string; transaction: string };
}) {
  if (opts.mode === "demo" && !isLocalDemoAllowed()) throw new Error("Demo payments disabled");
  // Imports are resolved before taking a database connection. Nothing below
  // sends push, contacts a provider or opens a chat inside the transaction.
  const { postSettlement, postCancelledSettlement } = await import("@/lib/ledger");
  const { recordBookingEvent } = await import("@/lib/booking-events");
  const { notifyPaymentReceived, scheduleNotificationDelivery } = await import("@/lib/notifications");
  const { commitReservation, releaseReservation } = await import("@/lib/rewards/ledger");
  const { initializeHandoverCodes } = await import("@/lib/otp");
  const { commitInventoryReservations } = await import("@/lib/inventory");
  const updated = await prisma.$transaction(async tx => {
    // Serialize provider replays and cancellation on the actual booking row.
    // Re-read after the lock so a waiter sees the committed verdict, including
    // REFUNDED, rather than reviving the snapshot it read before waiting.
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${opts.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: opts.bookingId } });
    if (!booking || booking.paymentStatus === "REFUNDED") return booking;
    if (booking.paymentProvider === "x402" || opts.mode === "x402" || opts.provider === "x402") {
      if (opts.mode !== "x402" || opts.provider !== "x402") throw new PaymentMismatchError("Original test crypto settlement required");
      const { assertX402Settlement } = await import("@/lib/x402-payments");
      await assertX402Settlement(tx, booking, opts.x402Settlement, opts.chargedCents);
    }
    if (booking.paymentProvider === "x402-mainnet" || opts.mode === "x402-mainnet" || opts.provider === "x402-mainnet") {
      if (opts.mode !== "x402-mainnet" || opts.provider !== "x402-mainnet")
        throw new PaymentMismatchError("Original mainnet settlement required.");
      const { assertMainnetSettlementForLedger } = await import("@/lib/x402-mainnet-ledger");
      await assertMainnetSettlementForLedger(tx, booking, opts.x402MainnetSettlement, opts.chargedCents);
    }
    if (opts.mode === "proposal") {
      const vendor = booking.vendorId
        ? await tx.vendor.findUnique({ where: { id: booking.vendorId } })
        : null;
      if (!vendor?.proposalOnly) throw new Error("Proposal settlement is only available to a proposal merchant");
    }
    const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) throw new PaymentMismatchError("Invalid booking amount");
    if (opts.chargedCents !== undefined) {
      // Validation before acquiring this lock cannot authorize a changed row.
      // Credits and provider/session ownership are checked again at commit time.
      const provider = opts.provider || (opts.mode === "webhook" ? "stripe" : opts.mode);
      if (booking.paymentProvider && booking.paymentProvider !== provider) throw new PaymentMismatchError("Payment provider changed during settlement");
      if (provider === "stripe") {
        const snapshot = stripeCheckoutSnapshot(booking);
        const owned = opts.stripeSessionId && (booking.stripeSessionId === opts.stripeSessionId || snapshot?.sessionId === opts.stripeSessionId || (snapshot?.sessionId === null && opts.stripeCheckoutClaimId === snapshot.claimId));
        if (!owned) throw new PaymentMismatchError("Payment session changed during settlement");
        if (opts.chargedCents !== await expectedStripeChargeCents(booking, tx)) throw new PaymentMismatchError("Payment amount changed during settlement");
      } else if (provider === "paystack") {
        const evidence = opts.paystackTransaction;
        const attempt = evidence ? await tx.paystackAttempt.findUnique({ where: { reference: evidence.reference } }) : null;
        const expected = booking.status === "CANCELLED" ? attempt?.amountCents : totalCents - (booking.creditAppliedCents ?? 0);
        if (!evidence || !attempt || attempt.bookingId !== booking.id || attempt.amountCents !== opts.chargedCents || expected !== opts.chargedCents || attempt.currency.toLowerCase() !== booking.currency.toLowerCase() || booking.stripeSessionId || (attempt.transactionId && attempt.transactionId !== evidence.transactionId)) throw new PaymentMismatchError("Paystack ownership changed during settlement");
        await tx.paystackAttempt.update({ where: { id: attempt.id }, data: { status: "PAID", transactionId: evidence.transactionId } });
        await tx.paymentEvent.upsert({
          where: { providerEventId: `paystack:charge:${evidence.reference}` },
          create: { provider: "paystack", providerEventId: `paystack:charge:${evidence.reference}`, bookingId: booking.id, currency: booking.currency.toLowerCase(), type: "charge.success", status: "PROCESSED", amountCents: opts.chargedCents, paymentIntentId: evidence.transactionId, processedAt: new Date() },
          update: { status: "PROCESSED", amountCents: opts.chargedCents, paymentIntentId: evidence.transactionId, processedAt: new Date() },
        });
      }
    }
    if (booking.paymentStatus !== "PAID") {
      const now = new Date();
      const changed = await tx.booking.updateMany({
        where: { id: booking.id, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] } },
        data: {
          paymentStatus: "PAID", paidAt: now,
          ...(booking.dispatchReady && !booking.dispatchOpenedAt && booking.status !== "CANCELLED" ? { dispatchOpenedAt: now } : {}),
          ...(booking.vendorId && booking.status !== "CANCELLED" ? { merchantStatus: "PENDING" } : {}),
          paymentProvider: opts.provider || opts.mode || booking.paymentProvider || "demo",
          stripeSessionId: opts.stripeSessionId ?? booking.stripeSessionId,
          stripePaymentIntentId: opts.stripePaymentIntentId ?? booking.stripePaymentIntentId,
          aiAgentLog: booking.status === "CANCELLED"
            ? mergeAgentLog(booking.aiAgentLog, { ...(opts.mode === "x402" ? { testMode: true } : {}), payment: { mode: opts.mode, provider: opts.provider || opts.mode, paidAt: now.toISOString(), sessionId: opts.stripeSessionId } })
            : initializeHandoverCodes(mergeAgentLog(booking.aiAgentLog, { ...(opts.mode === "x402" ? { testMode: true } : {}), payment: { mode: opts.mode, provider: opts.provider || opts.mode, paidAt: now.toISOString(), sessionId: opts.stripeSessionId } }), booking, now),
        },
      });
      if (!changed.count) throw new Error("Payment state changed. Retry confirmation.");
    }
    const paid = await tx.booking.findUnique({ where: { id: booking.id } });
    if (!paid) throw new Error("Booking disappeared during settlement");
    // These idempotent writes also repair a PAID row left incomplete by the old
    // non-transactional handler. A failure propagates to the provider's retry.
    if (opts.mode !== "proposal") {
      if (paid.status === "CANCELLED") {
        const expected = paid.paymentProvider === "stripe" ? await expectedStripeChargeCents(paid, tx) : opts.chargedCents;
        if (expected === undefined || (opts.chargedCents !== undefined && opts.chargedCents !== expected)) throw new PaymentMismatchError("Cancelled payment amount requires reconciliation");
        await postCancelledSettlement(paid.id, expected, tx);
        // Credit on an unpaid cancellation was released, not spent. If its
        // release failed earlier, finish it here without consuming it first.
        if (paid.creditAppliedCents > 0) {
          await releaseReservation(paid.id, "Payment arrived after cancellation", tx);
          const spent = await tx.rewardEntry.findMany({ where: { bookingId: paid.id, kind: "REDEMPTION", status: "POSTED", amountCents: { lt: 0 } }, select: { id: true } });
          if (!spent.length) await tx.booking.updateMany({ where: { id: paid.id }, data: { creditAppliedCents: 0 } });
        }
      } else await postSettlement(paid.id, tx);
    }
    const event = await tx.bookingEvent.findFirst({ where: { bookingId: paid.id, event: "PAYMENT_CONFIRMED" } });
    if (!event) await recordBookingEvent({
      bookingId: paid.id, event: "PAYMENT_CONFIRMED", actorType: "PROVIDER",
      actorId: opts.stripeSessionId ?? null, previousState: booking.paymentStatus, nextState: "PAID",
      metadata: { mode: opts.mode, provider: paid.paymentProvider, amountCents: paid.totalCents ?? Math.round(paid.total * 100), currency: paid.currency },
    }, tx);
    if (paid.status !== "CANCELLED" && paid.creditAppliedCents > 0) await commitReservation(paid.id, tx);
    if (paid.status !== "CANCELLED") await commitInventoryReservations(paid.id, tx);
    if (paid.status === "CANCELLED" && paid.paymentProvider === "stripe") {
      const requested = await tx.bookingEvent.findFirst({ where: { bookingId: paid.id, event: "REFUND_REQUESTED" } });
      if (!requested) await recordBookingEvent({ bookingId: paid.id, event: "REFUND_REQUESTED", actorType: "SYSTEM", metadata: { reason: "paid after cancellation", provider: "stripe" } }, tx);
    }
    if (paid.status !== "CANCELLED") await notifyPaymentReceived({
      bookingId: paid.id, userId: paid.userId, type: paid.type, total: paid.total,
      provider: paid.paymentProvider || opts.provider || opts.mode, commerce: paid.aiAgentLog,
    }, tx);
    return paid;
  }, { maxWait: 10_000, timeout: 15_000 });
  if (!updated || updated.paymentStatus === "REFUNDED") return updated;
  scheduleNotificationDelivery();
  // These effects run only after commit and remain safe to retry even when the
  // booking was already PAID. Recovery can re-enter confirmation to repair them.
  if (updated.status === "CANCELLED") {
    if (updated.paymentProvider === "x402") {
      const { recordX402RefundReview } = await import("@/lib/x402-payments");
      await recordX402RefundReview(updated.id);
    }
    if (updated.paymentProvider === "stripe") {
      const { requestRefund } = await import("@/lib/recovery");
      await requestRefund(updated.id, updated.stripePaymentIntentId, "paid after cancellation", { retry: true });
    }
    return updated;
  }
  if (opts.mode !== "proposal" && updated.vendorId) {
    const { openMerchantChat } = await import("@/lib/chat-lifecycle");
    await openMerchantChat(updated.id);
  }
  return updated;
}

/** Keep the provider's refund handle before accounting, so retry only retrieves it. */
export async function rememberStripeRefund(input: { bookingId: string; paymentIntentId: string; refund: Stripe.Refund }) {
  const refundPi = typeof input.refund.payment_intent === "string" ? input.refund.payment_intent : input.refund.payment_intent?.id;
  if (refundPi !== input.paymentIntentId || !input.refund.id || !Number.isSafeInteger(input.refund.amount) || input.refund.amount <= 0) throw new PaymentMismatchError("Refund has no owned provider evidence");
  const { recordBookingEvent } = await import("@/lib/booking-events");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${input.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
    if (!booking || booking.paymentProvider && booking.paymentProvider !== "stripe" || booking.stripePaymentIntentId !== refundPi || input.refund.currency !== booking.currency.toLowerCase()) throw new PaymentMismatchError("Refund has no owned provider evidence");
    const old = (booking.aiAgentLog as { refund?: { id?: string; status?: string; amountCents?: number } } | null)?.refund;
    const status = input.refund.status || "pending";
    if (old?.id === input.refund.id && old.status === status && old.amountCents === input.refund.amount) return;
    await tx.booking.updateMany({ where: { id: booking.id }, data: { aiAgentLog: mergeAgentLog(booking.aiAgentLog, {
      refund: { id: input.refund.id, status, amountCents: input.refund.amount, currency: input.refund.currency, verifiedAt: new Date().toISOString() },
    }) } });
    await recordBookingEvent({ bookingId: booking.id, event: "REFUND_PROVIDER_CONFIRMED", actorType: "PROVIDER", actorId: input.refund.id, metadata: { provider: "stripe", providerStatus: status, amountCents: input.refund.amount, currency: input.refund.currency } }, tx);
  });
}

/** Commit a verified full Stripe refund with the exact financial reversal. */
export async function confirmStripeFullRefund(input: { bookingId: string; paymentIntentId: string; refundId: string; amountCents: number }) {
  const { postFullRefundReversal, postCancelledSettlement, postSettlement } = await import("@/lib/ledger");
  const { recordBookingEvent } = await import("@/lib/booking-events");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${input.bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: input.bookingId } });
    if (!booking || booking.stripePaymentIntentId !== input.paymentIntentId || booking.paymentProvider && booking.paymentProvider !== "stripe" || !["PAID", "REFUNDED"].includes(booking.paymentStatus)) throw new PaymentMismatchError("Refund has no owned Stripe payment");
    if (await tx.partialAdjustment.findFirst({ where: { bookingId: booking.id, status: { in: ["APPROVED", "PENDING", "FAILED"] } }, select: { id: true } })) throw new PaymentMismatchError("An approved goods refund requires reconciliation before the remaining full refund");
    const charge = await tx.ledgerEntry.findUnique({ where: { reference: `${booking.id}:charge` } });
    const original = charge?.amountCents ?? await expectedStripeChargeCents(booking, tx);
    const partials = await tx.ledgerEntry.findMany({ where: { bookingId: booking.id, account: "CUSTOMER", entryType: "REFUND", reference: { contains: ":partial:" } }, select: { amountCents: true, reference: true } });
    const expected = original + partials.reduce((sum, entry) => sum + entry.amountCents, 0);
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents !== expected) throw new PaymentMismatchError(`Refunded ${input.amountCents} cents against an order of ${expected} cents`);
    if (!charge) {
      if (booking.status === "CANCELLED") await postCancelledSettlement(booking.id, original, tx);
      else await postSettlement(booking.id, tx);
    }
    await postFullRefundReversal(booking.id, "Full Stripe refund returned to the customer", tx);
    await tx.booking.updateMany({ where: { id: booking.id, paymentStatus: { in: ["PAID", "REFUNDED"] } }, data: { paymentStatus: "REFUNDED" } });
    const recorded = await tx.bookingEvent.findFirst({ where: { bookingId: booking.id, event: "REFUND_SUCCEEDED" } });
    if (!recorded) await recordBookingEvent({ bookingId: booking.id, event: "REFUND_SUCCEEDED", actorType: "PROVIDER", actorId: input.refundId, previousState: "PAID", nextState: "REFUNDED", metadata: { refundedCents: input.amountCents, provider: "stripe" } }, tx);
    return true;
  }, { maxWait: 10_000, timeout: 15_000 });
}

async function markBookingPaymentFailed(bookingId: string, source?: { sessionId?: string; paymentIntentId?: string }) {
  const { recordBookingEvent } = await import("@/lib/booking-events");
  const { notifyCustomer, scheduleNotificationDelivery } = await import("@/lib/notifications");
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    const changed = await tx.booking.updateMany({
      where: { id: bookingId, paymentStatus: "PENDING",
        ...(source?.sessionId ? { stripeSessionId: source.sessionId } : {}),
        ...(source?.paymentIntentId ? { stripePaymentIntentId: source.paymentIntentId } : {}),
      },
      data: { paymentStatus: "FAILED" },
    });
    if (changed.count && booking) {
      await recordBookingEvent({ bookingId, event: "PAYMENT_FAILED", actorType: "PROVIDER", previousState: "PENDING", nextState: "FAILED" }, tx);
      await notifyCustomer({
        userId: booking.userId, title: "Payment failed",
        body: "Your payment did not go through. Open Orders to try again.",
        type: "PAYMENT_FAILED", bookingId, href: "/orders",
      }, tx);
    }
    return changed;
  });
  if (result.count) scheduleNotificationDelivery();
  return result;
}

export async function createStripeCheckout(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { user: true, vendor: true },
  });
  if (!booking) throw new Error("Booking not found");
  if (booking.paymentStatus === "PAID") throw new Error("Already paid");
  if (["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED") throw new Error("Order is closed");

  if (booking.vendorId && (!booking.vendor || booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED")) throw new Error("This merchant cannot accept payments yet.");
  if (booking.paymentProvider === "paystack") throw new Error("This order uses Paystack.");
  if (booking.paymentProvider && booking.paymentProvider !== "stripe") throw new Error("This order already uses another payment provider.");
  const stripe = getStripe();
  // What is due, not what the order is worth: reward credit the platform funded is
  // not charged to the card.
  const { amountDueCents } = await import("@/lib/rewards/redemption");
  const amountCents = amountDueCents(booking);
  if (!Number.isSafeInteger(amountCents) || amountCents < 50) {
    throw new Error("Invalid booking total. Request a new quote.");
  }
  const currency = (booking.currency || "zar").toLowerCase();

  // A retry must verify the previous session, including after a failure. An
  // unavailable provider is not evidence that it is safe to charge again.
  if (booking.stripeSessionId) {
    let existing: Stripe.Checkout.Session;
    try {
      existing = await stripe.checkout.sessions.retrieve(booking.stripeSessionId);
    } catch {
      throw new Error("Unable to verify the existing checkout. Retry shortly.");
    }
    if (existing.status === "complete" || existing.payment_status === "paid") {
      throw new Error("Payment is processing. Check Orders for confirmation.");
    }
    if (existing.status === "open" && existing.url) {
      if (existing.amount_total !== amountCents || existing.currency !== currency ||
          existing.metadata?.bookingId !== booking.id || existing.metadata?.userId !== booking.userId) {
        throw new PaymentMismatchError("Existing checkout does not match the booking. Contact support.");
      }
      return { session: existing, reused: true as const };
    }
    if (existing.status !== "expired") {
      throw new Error("Unable to verify the existing checkout. Retry shortly.");
    }
  }

  const checkoutKey = `checkout:${booking.id}:${booking.stripeSessionId || "initial"}`;
  const claimId = createHash("sha256").update(`${checkoutKey}:${booking.userId}:${amountCents}:${currency}`).digest("hex");
  const snapshot: StripeCheckoutSnapshot = { claimId, amountCents, creditCents: booking.creditAppliedCents ?? 0, totalCents: booking.totalCents ?? Math.round(booking.total * 100), currency, userId: booking.userId, sessionId: null };
  // Claim the provider before contacting it. Paystack uses the reciprocal
  // conditional claim, so concurrent requests cannot open two chargeable sessions.
  const claimed = await prisma.booking.updateMany({
    where: {
      id: booking.id,
      status: { notIn: ["CANCELLED", "COMPLETED"] },
      paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] },
      stripeSessionId: booking.stripeSessionId,
      // The amount below was worked out from the credit read above. Credit
      // applied since then would make the session charge more than is due, so
      // the claim fails and the customer is asked to try again instead.
      creditAppliedCents: booking.creditAppliedCents,
      OR: [{ paymentProvider: null }, { paymentProvider: "stripe" }],
    },
    data: { paymentProvider: "stripe", paymentStatus: "PENDING", aiAgentLog: mergeAgentLog(booking.aiAgentLog, { stripeCheckout: snapshot }) },
  });
  if (!claimed.count) throw new Error("Order changed. Refresh before paying.");

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: booking.user.email.includes("@nowww.local")
      ? undefined
      : booking.user.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency,
          unit_amount: amountCents,
          product_data: {
            name: `nowww ${booking.type}`,
            description: `Booking ${booking.id}`,
            metadata: { bookingId: booking.id },
          },
        },
      },
    ],
    metadata: {
      bookingId: booking.id,
      userId: booking.userId,
      type: booking.type,
      checkoutClaimId: claimId,
    },
    payment_intent_data: {
      metadata: {
        bookingId: booking.id,
        userId: booking.userId,
        checkoutClaimId: claimId,
      },
    },
    success_url: `${appUrl()}/checkout/success?session_id={CHECKOUT_SESSION_ID}&provider=stripe`,
    cancel_url: `${appUrl()}/orders?cancelled=1&booking_id=${booking.id}&provider=stripe`,
  }, { idempotencyKey: checkoutKey });

  // Merge the ownership receipt under the same row lock used by settlement.
  // A provider webhook can arrive while initialize is returning; a stale JSON
  // snapshot must not erase payment or handover metadata committed meanwhile.
  const saved = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${booking.id} FOR UPDATE`;
    const latest = await tx.booking.findUnique({ where: { id: booking.id } });
    if (!latest || stripeCheckoutSnapshot(latest)?.claimId !== claimId) throw new PaymentMismatchError("Checkout claim changed during provider initialization");
    await tx.booking.updateMany({
      where: { id: booking.id, paymentProvider: "stripe", aiAgentLog: { path: ["stripeCheckout", "claimId"], equals: claimId } },
      data: { aiAgentLog: mergeAgentLog(latest.aiAgentLog, { stripeCheckout: { ...snapshot, sessionId: session.id } }) },
    });
    if (["PAID", "REFUNDED"].includes(latest.paymentStatus)) return { count: 0, settled: true };
    const changed = await tx.booking.updateMany({
      where: {
        id: booking.id, paymentProvider: "stripe", stripeSessionId: booking.stripeSessionId,
        paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] }, status: { notIn: ["CANCELLED", "COMPLETED"] },
      },
      data: { paymentStatus: "PENDING", paymentProvider: "stripe", stripeSessionId: session.id },
    });
    return { ...changed, settled: false };
  });
  if (!saved.count) {
    if (saved.settled) throw new Error("Payment is already processing or has been returned. Check Orders before attempting payment again.");
    try { await stripe.checkout.sessions.expire(session.id); }
    catch (e) { logError("[createStripeCheckout.expire]", e); }
    throw new Error("This order changed while checkout was opening. Check Orders before attempting payment again.");
  }

  const { recordBookingEvent } = await import("@/lib/booking-events");
  await recordBookingEvent({
    bookingId: booking.id,
    event: "PAYMENT_INITIATED",
    actorType: "CUSTOMER",
    actorId: booking.userId,
    previousState: booking.paymentStatus,
    nextState: "PENDING",
    metadata: { sessionId: session.id, amountCents, currency },
  });

  return { session, reused: false as const };
}

 type EventOutcome = {
  /** Terminal states end processing; RECEIVED and FAILED may be retried. */
  status: "PROCESSED" | "IGNORED" | "NEEDS_REVIEW" | "FAILED";
  detail?: string;
  bookingId?: string | null;
};

/** Facts worth keeping about an event, with nothing sensitive in them. */
function describeStripeEvent(event: Stripe.Event) {
  const object = event.data.object as Partial<Stripe.Checkout.Session> &
    Partial<Stripe.PaymentIntent> &
    Partial<Stripe.Charge>;
  const paymentIntent =
    typeof object.payment_intent === "string"
      ? object.payment_intent
      : object.payment_intent?.id;
  const sessionId = event.type.startsWith("checkout.session.") ? object.id : undefined;
  const amountCents =
    typeof object.amount_total === "number"
      ? object.amount_total
      : typeof object.amount === "number"
        ? object.amount
        : undefined;
  return {
    type: event.type,
    bookingId: object.metadata?.bookingId ?? null,
    sessionId: sessionId ?? null,
    paymentIntentId: paymentIntent ?? (event.type.startsWith("payment_intent.") ? object.id : null) ?? null,
    amountCents: amountCents ?? null,
    currency: object.currency ?? null,
  };
}

function isDuplicateKey(err: unknown) {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/** Permanent ignored/review verdicts stay terminal; settlement may repair on replay. */
const TERMINAL = ["PROCESSED", "IGNORED", "NEEDS_REVIEW"];

/**
 * Record a provider event and apply its accounting idempotently.
 *
 * The unique index on providerEventId is the idempotency guarantee. A replay of
 * a processed settlement re-enters the idempotent path to repair old partial
 * accounting or after-commit effects. Other terminal verdicts short-circuit.
 * An event that failed or never finished runs again, because the alternative
 * is a transient error that can never be retried. The handlers themselves use
 * conditional writes, so a genuine concurrent double-delivery is still safe.
 */
export async function receiveStripeEvent(event: Stripe.Event) {
  const facts = describeStripeEvent(event);
  let replay = false;
  let settledReplay = false;

  try {
    await prisma.paymentEvent.create({
      data: { provider: "stripe", providerEventId: event.id, ...facts, status: "RECEIVED" },
    });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const existing = await prisma.paymentEvent.findUnique({
      where: { providerEventId: event.id },
    });
    settledReplay = Boolean(existing?.status === "PROCESSED" && ["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type));
    if (existing && TERMINAL.includes(existing.status) && !settledReplay) {
      return {
        duplicate: true,
        replayed: false,
        status: existing.status,
        bookingId: existing.bookingId,
        detail: existing.detail ?? undefined,
      };
    }
    replay = true;
  }

  let outcome: EventOutcome;
  try {
    outcome = await handleStripeEvent(event);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Handler failed";
    await prisma.paymentEvent.update({
      where: { providerEventId: event.id },
      data: { status: "FAILED", detail, processedAt: new Date() },
    }).catch(() => undefined);
    throw err;
  }

  await prisma.paymentEvent.update({
    where: { providerEventId: event.id },
    data: {
      status: outcome.status,
      detail: outcome.detail ?? null,
      processedAt: new Date(),
      ...(outcome.bookingId ? { bookingId: outcome.bookingId } : {}),
    },
  }).catch(() => undefined);

  return { duplicate: settledReplay, replayed: replay && !settledReplay, ...outcome };
}

/**
 * The success page confirms settlement directly with the provider. That is not
 * a webhook event, but it is still a settlement decision worth recording, and
 * recording it keeps reconciliation from flagging every client-confirmed order.
 */
export async function recordClientConfirmation(input: {
  sessionId: string;
  bookingId: string;
  paymentIntentId?: string | null;
  amountCents?: number | null;
  currency?: string | null;
  status: EventOutcome["status"];
  detail?: string;
}) {
  try {
    await prisma.paymentEvent.create({
      data: {
        provider: "stripe",
        providerEventId: `session_confirm:${input.sessionId}`,
        type: "checkout.session.confirmed_by_client",
        bookingId: input.bookingId,
        sessionId: input.sessionId,
        paymentIntentId: input.paymentIntentId ?? null,
        amountCents: input.amountCents ?? null,
        currency: input.currency ?? null,
        status: input.status,
        detail: input.detail ?? null,
        processedAt: new Date(),
      },
    });
  } catch (err) {
    // A repeat visit to the success page is expected, not an error.
    if (!isDuplicateKey(err)) throw err;
  }
}

export async function handleStripeEvent(event: Stripe.Event): Promise<EventOutcome> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") {
        return { status: "IGNORED", detail: "Payment is still pending" };
      }
      const bookingId =
        session.metadata?.bookingId ||
        (await findBookingIdBySession(session.id));
      if (!bookingId) {
        // Money moved with nothing to attach it to. An operator must look.
        return { status: "NEEDS_REVIEW", detail: "Settled session has no matching booking" };
      }

      try {
        await validatePaidSession(session, bookingId);
      } catch (err) {
        // A mismatch is permanent: retrying forever would not fix it, so it goes
        // to the operator queue. An infrastructure failure is a different thing
        // and must keep propagating so the provider retries.
        if (!(err instanceof PaymentMismatchError)) throw err;
        return { status: "NEEDS_REVIEW", bookingId, detail: err.message };
      }

      const pi =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;

      await markBookingPaid({
        bookingId,
        stripeSessionId: session.id,
        stripePaymentIntentId: pi,
        stripeCheckoutClaimId: session.metadata?.checkoutClaimId,
        mode: "webhook",
        provider: "stripe",
        chargedCents: session.amount_total!,
      });
      return { status: "PROCESSED", bookingId };
    }

    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId =
        session.metadata?.bookingId ||
        (await findBookingIdBySession(session.id));
      if (!bookingId) return { status: "IGNORED", detail: "No matching booking" };
      await markBookingPaymentFailed(bookingId, { sessionId: session.id });
      return { status: "PROCESSED", bookingId };
    }

    case "payment_intent.payment_failed": {
      const pi = event.data.object as Stripe.PaymentIntent;
      const bookingId = pi.metadata?.bookingId;
      if (!bookingId) return { status: "IGNORED", detail: "No matching booking" };
      await markBookingPaymentFailed(bookingId, { paymentIntentId: pi.id });
      return { status: "PROCESSED", bookingId };
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const piId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (!piId) return { status: "IGNORED", detail: "Refund has no payment intent" };
      const booking = await prisma.booking.findFirst({
        where: { stripePaymentIntentId: piId },
        select: { id: true, total: true, totalCents: true, creditAppliedCents: true },
      });
      const refundedCents = charge.amount_refunded ?? 0;

      if (!charge.refunded) {
        if (booking && charge.refunds?.data?.length) {
          try {
            const { reconcileStripeGoodsRefund } = await import("@/lib/partial-refunds");
            const matched = await reconcileStripeGoodsRefund(booking.id, piId, charge.refunds.data);
            if (matched) {
              const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: booking.id, account: "CUSTOMER", entryType: "REFUND", reference: { contains: ":partial:" } }, select: { amountCents: true } });
              if (-entries.reduce((sum, entry) => sum + entry.amountCents, 0) === refundedCents) return { status: "PROCESSED", bookingId: booking.id };
            }
          } catch (err) {
            if (!(err instanceof PaymentMismatchError)) throw err;
            return { status: "NEEDS_REVIEW", bookingId: booking.id, detail: err.message };
          }
        }
        return {
          status: "NEEDS_REVIEW",
          bookingId: booking?.id ?? null,
          detail: `Partial refund of ${refundedCents} cents requires reconciliation`,
        };
      }
      if (!booking) {
        return { status: "NEEDS_REVIEW", detail: "Full refund has no matching booking" };
      }
      try {
        const partials = await prisma.ledgerEntry.findMany({ where: { bookingId: booking.id, account: "CUSTOMER", entryType: "REFUND", reference: { contains: ":partial:" } }, select: { amountCents: true } });
        if (partials.length) {
          const original = await prisma.ledgerEntry.findUnique({ where: { reference: `${booking.id}:charge` } });
          if (!original || refundedCents !== original.amountCents) throw new PaymentMismatchError("Full charge refund does not match the original charge");
          const approved = await prisma.partialAdjustment.findMany({ where: { bookingId: booking.id, status: "CONFIRMED", provider: "stripe" }, select: { providerRefundId: true } });
          const known = new Set(approved.map(row => row.providerRefundId));
          const remaining = original.amountCents + partials.reduce((sum, entry) => sum + entry.amountCents, 0);
          const candidates = (charge.refunds?.data ?? []).filter(refund => !known.has(refund.id) && refund.status === "succeeded" && refund.amount === remaining && refund.currency === original.currency.toLowerCase() && (typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id) === piId);
          if (candidates.length !== 1) throw new PaymentMismatchError("Full refund after omitted goods requires its exact remaining provider refund");
          await rememberStripeRefund({ bookingId: booking.id, paymentIntentId: piId, refund: candidates[0] });
          await confirmStripeFullRefund({ bookingId: booking.id, paymentIntentId: piId, refundId: candidates[0].id, amountCents: candidates[0].amount });
        } else await confirmStripeFullRefund({ bookingId: booking.id, paymentIntentId: piId, refundId: charge.id || piId, amountCents: refundedCents });
      } catch (err) {
        if (!(err instanceof PaymentMismatchError)) throw err;
        return { status: "NEEDS_REVIEW", bookingId: booking.id, detail: err.message };
      }
      return { status: "PROCESSED", bookingId: booking.id };
    }

    default:
      return { status: "IGNORED", detail: `Unhandled event type ${event.type}` };
  }
}

async function findBookingIdBySession(sessionId: string) {
  const b = await prisma.booking.findFirst({
    where: { stripeSessionId: sessionId },
    select: { id: true },
  });
  return b?.id;
}

/**
 * A permanent disagreement between the provider's session and the stored order.
 *
 * Distinct from an infrastructure failure: retrying will never resolve it, so it
 * belongs in the operator queue rather than in the provider's retry loop.
 */
export class PaymentMismatchError extends Error {
  constructor(message = "Payment does not match booking") {
    super(message);
    this.name = "PaymentMismatchError";
  }
}

/** Provider-verified settlement must match the persisted booking. */
export async function validatePaidSession(session: Stripe.Checkout.Session, bookingId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.paymentProvider && booking.paymentProvider !== "stripe" || session.payment_status !== "paid" ||
    session.metadata?.bookingId !== booking.id || session.metadata?.userId !== booking.userId ||
    session.currency !== booking.currency.toLowerCase() || !Number.isSafeInteger(session.amount_total)) throw new PaymentMismatchError();
  const snapshot = stripeCheckoutSnapshot(booking);
  const owned = snapshot
    ? (snapshot.sessionId === session.id || (snapshot.sessionId === null && session.metadata?.checkoutClaimId === snapshot.claimId)) && session.metadata?.checkoutClaimId === snapshot.claimId
    : booking.stripeSessionId === session.id;
  if (!owned || session.amount_total !== await expectedStripeChargeCents(booking)) throw new PaymentMismatchError();
  return booking;
}
