import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Booking, YocoAttempt } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appUrl, hasYoco, yocoMode } from "@/lib/env";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { amountDueCents } from "@/lib/rewards/redemption";
import { markBookingPaid, PaymentMismatchError } from "@/lib/payments";
import { postSettlement, postFullRefundReversal } from "@/lib/ledger";
import { recordBookingEvent } from "@/lib/booking-events";
import { yocoId, yocoRequest, yocoWebhookKey, type YocoEvent } from "@/lib/yoco";

// Yoco forgets idempotency keys after 24h. Leave a safety margin and never
// silently retry an uncertain financial POST after the guarantee expires.
export const YOCO_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const recent = (date: Date) => Date.now() - date.getTime() < YOCO_RETRY_WINDOW_MS;
const duplicate = (error: unknown) => (error as { code?: string })?.code === "P2002";
const accountKeyHash = () => createHash("sha256").update(process.env.YOCO_SECRET_KEY?.trim() || "").digest("hex");
function origin() {
  const url = new URL(appUrl());
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Yoco needs the HTTPS website origin configured.");
  return url.origin;
}
export const yocoForwardUrl = (attempt: Pick<YocoAttempt, "returnOrigin" | "linkToken">) => `${attempt.returnOrigin}/pay/yoco/${attempt.linkToken}`;

export async function createYocoCheckout(bookingId: string) {
  if (!hasYoco() || !yocoWebhookKey()) throw new Error("Yoco checkout is awaiting account and webhook configuration.");
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { vendor: true } });
  if (!booking) throw new Error("Booking not found");
  if (["PAID", "REFUNDED"].includes(booking.paymentStatus) || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new Error("Order is closed or already paid.");
  if (booking.vendor && (booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED")) throw new Error("This merchant cannot accept payments yet.");
  if (booking.stripeSessionId || (booking.paymentProvider && booking.paymentProvider !== "yoco")) throw new Error("This order already uses another payment provider.");
  const total = amountDueCents(booking), mode = yocoMode();
  if (!Number.isSafeInteger(total) || total < 200 || total > 2147483647 || booking.currency.toUpperCase() !== "ZAR") throw new Error("Yoco requires a rand payment of at least R2.00.");
  let attempt = await prisma.yocoAttempt.findUnique({ where: { bookingId } });
  let fresh = false;
  if (!attempt) {
    try {
      attempt = await prisma.$transaction(async tx => {
        const claimed = await tx.booking.updateMany({ where: {
          id: bookingId, status: { notIn: ["CANCELLED", "COMPLETED"] }, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] },
          stripeSessionId: null, totalCents: booking.totalCents, total: booking.total, currency: booking.currency, creditAppliedCents: booking.creditAppliedCents,
          OR: [{ paymentProvider: null }, { paymentProvider: "yoco" }],
        }, data: { paymentProvider: "yoco", paymentStatus: "PENDING" } });
        if (!claimed.count) throw new Error("Order changed. Refresh before paying.");
        return tx.yocoAttempt.create({ data: { bookingId, requestKey: randomUUID(), linkToken: randomBytes(24).toString("base64url"),
          returnOrigin: origin(), accountKeyHash: accountKeyHash(), amountCents: total, currency: "ZAR", mode } });
      });
      fresh = true;
    } catch (error) {
      if (!duplicate(error)) throw error;
      attempt = await prisma.yocoAttempt.findUnique({ where: { bookingId } });
    }
  }
  if (!attempt || attempt.mode !== mode || attempt.accountKeyHash !== accountKeyHash() || attempt.amountCents !== total) throw new Error("Payment configuration changed. Contact support before paying.");
  if (["PAID", "REFUNDED"].includes(attempt.status)) throw new Error("Payment received. Check Orders for confirmation.");
  if (attempt.checkoutUrl) {
    safeCheckoutUrl(attempt.checkoutUrl, "yoco");
    return { url: yocoForwardUrl(attempt), bookingId, reused: true, testMode: attempt.mode === "test" };
  }
  if (!recent(attempt.createdAt)) {
    await review(attempt, "checkout.unconfirmed", "Checkout response is uncertain and its retry window has expired. Reconcile in Yoco; do not open another payment.");
    throw new Error("Existing payment needs verification. Contact support before paying again.");
  }
  // Persisted origin and amount keep every byte of the retry body stable.
  const returnUrl = `${attempt.returnOrigin}/checkout/success?provider=yoco&booking_id=${encodeURIComponent(bookingId)}`;
  const checkout = await yocoRequest("/checkouts", {
    amount: attempt.amountCents, currency: attempt.currency, successUrl: returnUrl, cancelUrl: returnUrl, failureUrl: returnUrl,
    metadata: { nowwwRequestKey: attempt.requestKey }, clientReferenceId: bookingId,
  }, attempt.requestKey);
  if (!yocoId(checkout.id) || checkout.amount !== attempt.amountCents || checkout.currency !== attempt.currency || checkout.processingMode !== attempt.mode ||
      !["created", "started", "processing", "completed"].includes(String(checkout.status))) {
    await review(attempt, "checkout.mismatch", "Checkout response does not match the approved order.");
    throw new PaymentMismatchError("Yoco checkout requires reconciliation.");
  }
  const url = safeCheckoutUrl(checkout.redirectUrl, "yoco");
  const stored = await prisma.yocoAttempt.updateMany({ where: { id: attempt.id, OR: [{ checkoutId: null }, { checkoutId: checkout.id }] }, data: { checkoutId: checkout.id, checkoutUrl: url } });
  if (!stored.count) throw new PaymentMismatchError("Yoco checkout reference changed.");
  await prisma.yocoAttempt.updateMany({ where: { id: attempt.id, status: "INITIALIZING" }, data: { status: "PENDING" } });
  await recordBookingEvent({ bookingId, event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: booking.userId,
    metadata: { provider: "yoco", checkoutId: checkout.id, amountCents: total, currency: "ZAR", testMode: mode === "test" } });
  if (checkout.status === "completed") throw new Error("Payment is awaiting signed confirmation. Check Orders before paying again.");
  return { url: yocoForwardUrl(attempt), bookingId, reused: !fresh, testMode: mode === "test" };
}

async function review(attempt: YocoAttempt, type: string, detail: string) {
  const providerEventId = `yoco:review:${attempt.id}:${type}`;
  await prisma.paymentEvent.upsert({ where: { providerEventId }, create: {
    provider: "yoco", providerEventId, bookingId: attempt.bookingId, type, amountCents: attempt.amountCents, currency: "zar", status: "NEEDS_REVIEW", detail,
  }, update: { status: "NEEDS_REVIEW", detail } });
}

export function validateYocoPayment(event: YocoEvent, attempt: YocoAttempt, booking: Booking) {
  const p = event.payload;
  if (booking.paymentProvider !== "yoco" || booking.stripeSessionId || booking.id !== attempt.bookingId ||
      p.checkoutId !== attempt.checkoutId || p.currency !== "ZAR" || attempt.currency !== "ZAR" || booking.currency.toUpperCase() !== "ZAR" ||
      p.mode !== attempt.mode || p.amount !== attempt.amountCents ||
      (booking.status !== "CANCELLED" && booking.paymentStatus !== "REFUNDED" && amountDueCents(booking) !== attempt.amountCents) ||
      (p.requestKey && p.requestKey !== attempt.requestKey) ||
      (p.type === "payment" && attempt.paymentId && attempt.paymentId !== p.id) ||
      (p.type === "refund" && attempt.refundId && attempt.refundId !== p.id)) throw new PaymentMismatchError("Yoco event does not match the full payment.");
}

/** Called only after raw-body signature and freshness verification. */
export async function handleYocoWebhook(event: YocoEvent) {
  let attempt = await prisma.yocoAttempt.findUnique({ where: { checkoutId: event.payload.checkoutId } });
  if (!attempt) {
    // A provider can notify before the checkout POST response is saved. Only
    // our persisted unpredictable request key can identify that race. Ask for
    // a retry; never bind a checkout using an arbitrary bookingId in metadata.
    const opening = event.payload.requestKey ? await prisma.yocoAttempt.findUnique({ where: { requestKey: event.payload.requestKey } }) : null;
    if (opening) throw new Error("Checkout response not yet persisted; retry event.");
    return { ignored: true };
  }
  const providerEventId = `yoco:${event.id}`;
  let receipt;
  try {
    receipt = await prisma.paymentEvent.upsert({ where: { providerEventId }, create: {
      provider: "yoco", providerEventId, bookingId: attempt.bookingId, type: event.type, sessionId: event.payload.checkoutId,
      paymentIntentId: event.payload.id, amountCents: event.payload.amount, currency: event.payload.currency.toLowerCase(),
    }, update: {} });
  } catch (error) {
    // Prisma can emulate an empty-update upsert with a read then insert.
    // Concurrent copies then hit the unique index: read the winner rather
    // than fail a correctly signed delivery. Other database failures retry.
    if (!duplicate(error)) throw error;
    receipt = await prisma.paymentEvent.findUnique({ where: { providerEventId } });
    if (!receipt) throw error;
  }
  try {
    if (receipt.provider !== "yoco" || receipt.bookingId !== attempt.bookingId || receipt.type !== event.type || receipt.paymentIntentId !== event.payload.id ||
        receipt.amountCents !== event.payload.amount || receipt.currency !== event.payload.currency.toLowerCase()) throw new PaymentMismatchError("Yoco event ID was reused with different data.");
    const original = await prisma.booking.findUniqueOrThrow({ where: { id: attempt.bookingId } });
    validateYocoPayment(event, attempt, original);
    if (receipt.status === "PROCESSED" || receipt.status === "IGNORED") return { received: true };
    await prisma.$transaction(async tx => {
      // Serialize payment/failure/refund observations on the same order. The
      // external API and existing settlement fan-out run after releasing it.
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${attempt!.bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: attempt!.bookingId } });
      attempt = await tx.yocoAttempt.findUniqueOrThrow({ where: { id: attempt!.id } });
      validateYocoPayment(event, attempt, booking);
      if (event.type === "payment.succeeded") {
        await tx.yocoAttempt.update({ where: { id: attempt.id }, data: { paymentId: event.payload.id, ...(attempt.status !== "REFUNDED" ? { status: "PAID" } : {}) } });
      } else if (event.type === "payment.failed") {
        if (!["PAID", "REFUNDED"].includes(booking.paymentStatus) && !["PAID", "REFUNDED"].includes(attempt.status)) {
          await tx.yocoAttempt.update({ where: { id: attempt.id }, data: { status: "FAILED" } });
          await tx.booking.updateMany({ where: { id: booking.id, paymentProvider: "yoco", paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] } }, data: { paymentStatus: "FAILED" } });
        }
      } else if (event.type === "refund.succeeded") {
        if (!attempt.paymentId || !["PAID", "REFUNDED"].includes(booking.paymentStatus)) throw new Error("Payment not settled yet; retry refund event.");
        await tx.yocoAttempt.update({ where: { id: attempt.id }, data: { refundId: event.payload.id, refundStatus: "succeeded", status: "REFUNDED" } });
        await tx.booking.updateMany({ where: { id: booking.id, paymentProvider: "yoco", paymentStatus: "PAID" }, data: { paymentStatus: "REFUNDED" } });
      } else {
        throw new PaymentMismatchError("Yoco refund failed; reconcile with the provider.");
      }
    });
    if (event.type === "payment.succeeded") {
      const settled = await markBookingPaid({ bookingId: attempt!.bookingId, mode: "yoco", provider: "yoco" });
      // Repeat safely after a crash between the booking write and the ledger.
      if (settled?.paymentStatus === "PAID") await postSettlement(settled.id);
      if (settled?.status === "CANCELLED" && settled.paymentStatus === "PAID") await requestYocoRefund(settled.id);
    } else if (event.type === "refund.succeeded") {
      // A refund webhook can race the payment's post-commit ledger write.
      // Ensure the original charge exists before reversing it.
      await postSettlement(attempt!.bookingId);
      await postFullRefundReversal(attempt!.bookingId, "Yoco verified full refund");
      await recordBookingEvent({ bookingId: attempt!.bookingId, event: "REFUND_SUCCEEDED", actorType: "PROVIDER", actorId: event.payload.id,
        previousState: "PAID", nextState: "REFUNDED", metadata: { provider: "yoco" } });
      await prisma.paymentEvent.updateMany({ where: { provider: "yoco", bookingId: attempt!.bookingId, status: "NEEDS_REVIEW", type: { startsWith: "refund." } },
        data: { status: "IGNORED", detail: "Resolved by a verified full refund", processedAt: new Date() } });
    }
    await prisma.paymentEvent.update({ where: { providerEventId }, data: { status: "PROCESSED", processedAt: new Date() } });
    return { received: true };
  } catch (error) {
    if (error instanceof PaymentMismatchError) await prisma.paymentEvent.update({ where: { providerEventId }, data: { status: "NEEDS_REVIEW", detail: error.message, processedAt: new Date() } });
    throw error;
  }
}

/** Full refunds only. API acceptance is pending until a signed refund receipt. */
export async function requestYocoRefund(bookingId: string, options: { recordRequest?: boolean } = {}) {
  const attempt = await prisma.yocoAttempt.findUnique({ where: { bookingId }, include: { booking: true } });
  if (!attempt || attempt.booking.paymentProvider !== "yoco" || !attempt.checkoutId || !attempt.paymentId) return false;
  if (options.recordRequest !== false) await recordBookingEvent({ bookingId, event: "REFUND_REQUESTED", actorType: "SYSTEM", metadata: { provider: "yoco" } });
  if (attempt.refundStatus === "succeeded" && attempt.booking.paymentStatus === "REFUNDED") return true;
  if (attempt.mode === "test") {
    await review(attempt, "refund.test_unsupported", "Yoco does not support test-mode refunds. No real money moved; this cannot prove a live refund.");
    return false;
  }
  if (!hasYoco() || yocoMode() !== attempt.mode || attempt.accountKeyHash !== accountKeyHash() || !yocoWebhookKey() || attempt.booking.paymentStatus !== "PAID") return false;
  if (attempt.refundId) return false;
  await prisma.yocoAttempt.updateMany({ where: { id: attempt.id, refundRequestedAt: null }, data: { refundRequestedAt: new Date(), refundStatus: "pending" } });
  const current = await prisma.yocoAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
  if (!current.refundRequestedAt || !recent(current.refundRequestedAt)) {
    await review(current, "refund.unconfirmed", "Refund retry window expired. Reconcile in Yoco before any further financial request.");
    return false;
  }
  try {
    const refund = await yocoRequest(`/checkouts/${attempt.checkoutId}/refund`, { amount: attempt.amountCents }, `refund-${attempt.requestKey}`);
    if (refund.id !== attempt.checkoutId || !yocoId(refund.refundId) || !["pending", "succeeded"].includes(String(refund.status))) throw new Error("Unverified refund response");
    // A webhook can win while the response is in flight. Never regress it.
    await prisma.yocoAttempt.updateMany({ where: { id: attempt.id, refundStatus: { not: "succeeded" }, OR: [{ refundId: null }, { refundId: refund.refundId }] },
      data: { refundId: refund.refundId, refundStatus: "pending" } });
    return false;
  } catch {
    await review(attempt, "refund.unconfirmed", "Refund response was not verified. Recovery may retry the same request only within its idempotency window.");
    return false;
  }
}
