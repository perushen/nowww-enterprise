import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { appUrl, hasStripe, hasPaystack, paymentProvider } from "@/lib/env";
import { logError } from "@/lib/observability";
import { assertCheckoutPickup, lockMerchantPickup } from "@/lib/merchant-pickup";

export type PaymentProvider = "stripe" | "paystack" | "demo" | "auto";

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

/** Mark booking paid. Idempotent. Does not steal lifecycle status (keeps PENDING so Generals can still claim). */
export async function markBookingPaid(opts: {
  bookingId: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string | null;
  mode: "demo" | "stripe" | "webhook" | "proposal" | "paystack";
  provider?: string;
}) {
  if (opts.mode === "demo" && !isLocalDemoAllowed()) throw new Error("Demo payments disabled");
  const booking = await prisma.booking.findUnique({
    where: { id: opts.bookingId },
  });
  if (!booking) return null;

  // A proposal settles no money, so it is only ever allowed against a merchant
  // that is actually listed as a proposal. Checked here rather than trusted from
  // the caller: this is the mode that skips the ledger.
  if (opts.mode === "proposal") {
    const vendor = booking.vendorId
      ? await prisma.vendor.findUnique({ where: { id: booking.vendorId } })
      : null;
    if (!vendor?.proposalOnly) throw new Error("Proposal settlement is only available to a proposal merchant");
  }
  if (["PAID", "REFUNDED"].includes(booking.paymentStatus)) {
    // A payment-state commit may outlive a crashed ledger/fanout. Repair only
    // idempotent accounting here; never duplicate customer notifications.
    if (opts.mode !== "proposal") {
      const { postSettlement } = await import("@/lib/ledger");
      await postSettlement(booking.id);
    }
    return booking;
  }

  const result = await prisma.booking.updateMany({
    where: { id: opts.bookingId, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] } },
    data: {
      paymentStatus: "PAID",
      // The merchant clock and the dispatch budget both start from here.
      paidAt: new Date(),
      ...(booking.dispatchReady && !booking.dispatchOpenedAt ? { dispatchOpenedAt: new Date() } : {}),
      ...(booking.vendorId ? { merchantStatus:"PENDING" } : {}),
      paymentProvider:
        opts.provider ||
        opts.mode ||
        booking.paymentProvider ||
        "demo",
      // Keep PENDING / ASSIGNED / etc. Payment is orthogonal to dispatch lifecycle.
      stripeSessionId: opts.stripeSessionId ?? booking.stripeSessionId,
      stripePaymentIntentId:
        opts.stripePaymentIntentId ?? booking.stripePaymentIntentId,
      aiAgentLog: mergeAgentLog(booking.aiAgentLog, {
        payment: {
          mode: opts.mode,
          provider: opts.provider || opts.mode,
          paidAt: new Date().toISOString(),
          sessionId: opts.stripeSessionId,
        },
      }),
    },
  });

  const updated = await prisma.booking.findUnique({ where: { id: opts.bookingId } });
  if (!updated) return null;
  if (result.count === 0) {
    if (opts.mode !== "proposal" && ["PAID", "REFUNDED"].includes(updated.paymentStatus)) {
      const { postSettlement } = await import("@/lib/ledger");
      await postSettlement(updated.id);
    }
    return updated;
  }

  // Money arrived, so it must be accounted for. Preserve the real payment fact
  // if accounting fails, but return a retryable error so the replay repairs it.
  //
  // A proposal is the exception: no card was charged, nothing is owed to a
  // merchant or a driver, and posting it would put invented money in the books.
  if (opts.mode !== "proposal") {
    try {
      const { postSettlement } = await import("@/lib/ledger");
      await postSettlement(updated.id);
    } catch (e) {
      logError("[markBookingPaid.ledger]", e);
      // PAID records the real provider fact; retry must repair the ledger before
      // the callback/webhook can claim successful reconciliation.
      throw e;
    }
  }

  // The payment is committed above. Everything after it is guarded: a throw
  // here used to fail the webhook, and the provider's retry then found the
  // booking already paid and stopped, so whatever came after never ran.
  try {
    const { recordBookingEvent } = await import("@/lib/booking-events");
    await recordBookingEvent({
      bookingId: updated.id,
      event: "PAYMENT_CONFIRMED",
      // A webhook is the provider speaking; a success-page confirmation is still
      // the provider's verdict, read on the customer's behalf.
      actorType: "PROVIDER",
      actorId: opts.stripeSessionId ?? null,
      previousState: booking.paymentStatus,
      nextState: "PAID",
      metadata: {
        mode: opts.mode,
        provider: updated.paymentProvider,
        amountCents: updated.totalCents ?? Math.round(updated.total * 100),
        currency: updated.currency,
      },
    });
  } catch (e) {
    logError("[markBookingPaid.event]", e);
  }

  if (updated.status === "CANCELLED") {
    // Paid after it was cancelled: the customer must get the money back, and
    // nothing is fulfilled. Paystack does this in confirmPaystackPayment; a
    // Stripe payment had nothing that refunded it. requestRefund records
    // REFUND_REQUESTED before asking the provider, so if the provider is down
    // the recovery sweep finds the request and retries it. This runs only on
    // the write that moved the order to PAID, so a replay asks once.
    if (updated.paymentProvider === "stripe") {
      try {
        const { requestRefund } = await import("@/lib/recovery");
        await requestRefund(updated.id, updated.stripePaymentIntentId, "paid after cancellation");
      } catch (e) {
        logError("[markBookingPaid.refundAfterCancel]", e);
      }
    }
    return updated;
  }

  // Fan-out: customer + stores + Generals
  try {
    const { notifyPaymentReceived } = await import("@/lib/notifications");
    await notifyPaymentReceived({
      bookingId: updated.id,
      userId: updated.userId,
      type: updated.type,
      total: updated.total,
      provider: updated.paymentProvider || opts.provider || opts.mode,
      commerce: updated.aiAgentLog,
    });
  } catch (e) {
    logError("[markBookingPaid.notify]", e);
  }

  // The credit that was committed to this order has now actually been spent.
  // Idempotent, so a replayed webhook cannot spend it twice, and a failure here
  // leaves it reserved — which still counts against the balance, so nothing is
  // given away by the failure.
  if (updated.creditAppliedCents > 0) {
    try {
      const { commitReservation } = await import("@/lib/rewards/ledger");
      await commitReservation(updated.id);
    } catch (e) {
      logError("[markBookingPaid.credit]", e);
    }
  }

  // The store now has a paid order to prepare, which is the first moment it has
  // anything to ask the customer about. A proposal listing has nobody to ask:
  // it cannot take a real payment and has not agreed to supply anything.
  if (opts.mode !== "proposal" && updated.vendorId) {
    try {
      const { openMerchantChat } = await import("@/lib/chat-lifecycle");
      await openMerchantChat(updated.id);
    } catch (e) {
      logError("[markBookingPaid.chat]", e);
    }
  }

  return updated;
}

 async function markBookingPaymentFailed(bookingId: string, source?: { sessionId?: string; paymentIntentId?: string }) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
  });
  const result = await prisma.booking.updateMany({
    where: { id: bookingId, paymentStatus: "PENDING",
      ...(source?.sessionId ? { stripeSessionId: source.sessionId } : {}),
      ...(source?.paymentIntentId ? { stripePaymentIntentId: source.paymentIntentId } : {}),
    },
    data: { paymentStatus: "FAILED" },
  });

  if (result.count > 0 && booking) {
    const { recordBookingEvent } = await import("@/lib/booking-events");
    await recordBookingEvent({
      bookingId,
      event: "PAYMENT_FAILED",
      actorType: "PROVIDER",
      previousState: "PENDING",
      nextState: "FAILED",
    });
    try {
      const { notifyCustomer } = await import("@/lib/notifications");
      await notifyCustomer({
        userId: booking.userId,
        title: "Payment failed",
        body: "Your payment did not go through. Open Orders to try again.",
        type: "PAYMENT_FAILED",
        bookingId,
        href: "/orders",
      });
    } catch (e) {
      logError("[markBookingPaymentFailed.notify]", e);
    }
  }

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
  await assertCheckoutPickup(booking);
  if (booking.paymentProvider === "paystack") throw new Error("This order uses Paystack.");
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
      await assertCheckoutPickup(booking);
      return { session: existing, reused: true as const };
    }
    if (existing.status !== "expired") {
      throw new Error("Unable to verify the existing checkout. Retry shortly.");
    }
  }

  // Claim the provider before contacting it. Paystack uses the reciprocal
  // conditional claim, so concurrent requests cannot open two chargeable sessions.
  const claim = (tx: Pick<typeof prisma, "booking">) => tx.booking.updateMany({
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
    data: { paymentProvider: "stripe", paymentStatus: "PENDING" },
  });
  const claimed = booking.vendorId && booking.fulfillment === "delivery"
    ? await prisma.$transaction(async tx => {
      await lockMerchantPickup(tx, booking.vendorId!, booking.pickup);
      return claim(tx);
    }) : await claim(prisma);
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
    },
    payment_intent_data: {
      metadata: {
        bookingId: booking.id,
        userId: booking.userId,
      },
    },
    success_url: `${appUrl()}/checkout/success?session_id={CHECKOUT_SESSION_ID}&provider=stripe`,
    cancel_url: `${appUrl()}/orders?cancelled=1&booking_id=${booking.id}&provider=stripe`,
  }, { idempotencyKey: `checkout:${booking.id}:${booking.stripeSessionId || "initial"}` });

  const saved = await prisma.booking.updateMany({
    where: {
      id: booking.id, paymentProvider: "stripe", stripeSessionId: booking.stripeSessionId,
      paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] },
      // A cancellation can land while the provider is creating the session.
      // Saving it onto a closed order handed the customer a live payment link
      // for something that would never be fulfilled or refunded.
      status: { notIn: ["CANCELLED", "COMPLETED"] },
    },
    data: {
      paymentStatus: "PENDING",
      paymentProvider: "stripe",
      stripeSessionId: session.id,
    },
  });
  if (!saved.count) {
    // Nobody may pay a session this order no longer points at. If expiring it
    // fails, a payment against it still reaches markBookingPaid, which refunds
    // a cancelled order; the failure is logged rather than hidden.
    try {
      await stripe.checkout.sessions.expire(session.id);
    } catch (e) {
      logError("[createStripeCheckout.expire]", e);
    }
    throw new Error("This order changed while checkout was opening, so nothing was charged. Refresh your order before paying.");
  }

  try { await assertCheckoutPickup(booking); }
  catch (error) {
    // A move while the provider was opening the page must never hand a new link
    // to the customer. Keep the durable session reference for reconciliation.
    try { await stripe.checkout.sessions.expire(session.id); }
    catch (expireError) { logError("[createStripeCheckout.pickupExpire]", expireError); }
    throw error;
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

/** A terminal event has already been decided and must not run again. */
const TERMINAL = ["PROCESSED", "IGNORED", "NEEDS_REVIEW"];

/**
 * Record a provider event, then process it at most once.
 *
 * The unique index on providerEventId is the idempotency guarantee. A replay of
 * an event that already reached a terminal state short-circuits. A replay of one
 * that failed or never finished is allowed to run again, because the alternative
 * is a transient error that can never be retried. The handlers themselves use
 * conditional writes, so a genuine concurrent double-delivery is still safe.
 */
export async function receiveStripeEvent(event: Stripe.Event) {
  const facts = describeStripeEvent(event);
  let replay = false;

  try {
    await prisma.paymentEvent.create({
      data: { provider: "stripe", providerEventId: event.id, ...facts, status: "RECEIVED" },
    });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
    const existing = await prisma.paymentEvent.findUnique({
      where: { providerEventId: event.id },
    });
    if (existing && TERMINAL.includes(existing.status)) {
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

  return { duplicate: false, replayed: replay, ...outcome };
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
        mode: "webhook",
        provider: "stripe",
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

      // A partial refund must never be recorded as a full one. There is no
      // partial state on the booking yet, so the amount is preserved here and
      // the event is handed to an operator.
      if (!charge.refunded) {
        return {
          status: "NEEDS_REVIEW",
          bookingId: booking?.id ?? null,
          detail: `Partial refund of ${refundedCents} cents requires reconciliation`,
        };
      }
      if (!booking) {
        return { status: "NEEDS_REVIEW", detail: "Full refund has no matching booking" };
      }
      // What the provider actually charged, not what the order was worth: reward
      // credit the platform funded was never on the card, so it cannot come back
      // off it. Comparing against the order value would send every credit-paid
      // refund to an operator who has nothing to correct.
      const { amountDueCents } = await import("@/lib/rewards/redemption");
      const expectedCents = amountDueCents(booking);
      if (!Number.isSafeInteger(refundedCents) || refundedCents !== expectedCents) {
        return {
          status: "NEEDS_REVIEW",
          bookingId: booking.id,
          detail: `Refunded ${refundedCents} cents against an order of ${expectedCents} cents`,
        };
      }
      await prisma.booking.updateMany({
        where: { stripePaymentIntentId: piId },
        data: { paymentStatus: "REFUNDED" },
      });
      try {
        const { postFullRefundReversal } = await import("@/lib/ledger");
        await postFullRefundReversal(booking.id, "Full refund returned to the customer");
      } catch (e) {
        logError("[charge.refunded.ledger]", e);
      }
      const { recordBookingEvent } = await import("@/lib/booking-events");
      await recordBookingEvent({
        bookingId: booking.id,
        event: "REFUND_SUCCEEDED",
        actorType: "PROVIDER",
        actorId: piId,
        previousState: "PAID",
        nextState: "REFUNDED",
        metadata: { refundedCents },
      });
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
  // Checked against the amount due rather than the order value, because that is
  // what the session was opened for. Comparing against the full total would reject
  // every legitimate payment on an order that used credit.
  const { amountDueCents } = await import("@/lib/rewards/redemption");
  if (!booking || booking.paymentProvider === "paystack" || session.payment_status !== "paid" ||
    session.metadata?.bookingId !== booking.id ||
    session.metadata?.userId !== booking.userId ||
    (booking.stripeSessionId && booking.stripeSessionId !== session.id) ||
    session.currency !== booking.currency.toLowerCase() ||
    session.amount_total !== amountDueCents(booking)) {
    throw new PaymentMismatchError();
  }
  return booking;
}

