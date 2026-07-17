import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { appUrl, hasStripe } from "@/lib/env";

export type PaymentProvider = "stripe" | "demo" | "auto";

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

export function availablePaymentProviders(): Array<"stripe" | "demo"> {
  const list: Array<"stripe" | "demo"> = [];
  if (hasStripe()) list.push("stripe");
  if (list.length === 0) list.push("demo");
  return list;
}

export function resolveProvider(
  requested?: string | null,
): "stripe" | "demo" {
  const r = (requested || "auto").toLowerCase();
  if (r === "stripe" && hasStripe()) return "stripe";
  if (r === "demo") return "demo";

  // auto
  if (hasStripe()) return "stripe";
  return "demo";
}

/** Mark booking paid. Idempotent. Does not steal lifecycle status (keeps PENDING so Generals can still claim). */
export async function markBookingPaid(opts: {
  bookingId: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string | null;
  mode: "demo" | "stripe" | "webhook";
  provider?: string;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: opts.bookingId },
  });
  if (!booking) return null;
  if (booking.paymentStatus === "PAID") return booking;

  const updated = await prisma.booking.update({
    where: { id: opts.bookingId },
    data: {
      paymentStatus: "PAID",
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

  // Fan-out: customer + stores + Generals
  try {
    const { notifyPaymentReceived } = await import("@/lib/notifications");
    await notifyPaymentReceived({
      bookingId: updated.id,
      userId: updated.userId,
      type: updated.type,
      total: updated.total,
      provider: updated.paymentProvider || opts.provider || opts.mode,
    });
  } catch (e) {
    console.error("[markBookingPaid.notify]", e);
  }

  return updated;
}

export async function markBookingPaymentFailed(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
  });
  const result = await prisma.booking.updateMany({
    where: { id: bookingId, paymentStatus: "PENDING" },
    data: { paymentStatus: "FAILED" },
  });

  if (result.count > 0 && booking) {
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
      console.error("[markBookingPaymentFailed.notify]", e);
    }
  }

  return result;
}

export async function createStripeCheckout(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { user: true },
  });
  if (!booking) throw new Error("Booking not found");
  if (booking.paymentStatus === "PAID") throw new Error("Already paid");

  const stripe = getStripe();
  const amountCents = Math.max(50, Math.round(booking.total * 100));
  const currency = (booking.currency || "zar").toLowerCase();

  if (booking.stripeSessionId && booking.paymentStatus === "PENDING") {
    try {
      const existing = await stripe.checkout.sessions.retrieve(
        booking.stripeSessionId,
      );
      if (existing.status === "open" && existing.url) {
        return { session: existing, reused: true as const };
      }
    } catch {
      /* create new */
    }
  }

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
    expires_at: Math.floor(Date.now() / 1000) + 60 * 30,
  });

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      paymentStatus: "PENDING",
      paymentProvider: "stripe",
      stripeSessionId: session.id,
    },
  });

  return { session, reused: false as const };
}

/** @deprecated use createStripeCheckout */
export async function createCheckoutSession(bookingId: string) {
  return createStripeCheckout(bookingId);
}

export async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId =
        session.metadata?.bookingId ||
        (await findBookingIdBySession(session.id));
      if (!bookingId) return { handled: false, reason: "no bookingId" };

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
      return { handled: true, bookingId };
    }

    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId =
        session.metadata?.bookingId ||
        (await findBookingIdBySession(session.id));
      if (bookingId) await markBookingPaymentFailed(bookingId);
      return { handled: true, bookingId };
    }

    case "payment_intent.payment_failed": {
      const pi = event.data.object as Stripe.PaymentIntent;
      const bookingId = pi.metadata?.bookingId;
      if (bookingId) await markBookingPaymentFailed(bookingId);
      return { handled: Boolean(bookingId), bookingId };
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const piId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (!piId) return { handled: false };
      await prisma.booking.updateMany({
        where: { stripePaymentIntentId: piId },
        data: { paymentStatus: "REFUNDED" },
      });
      return { handled: true };
    }

    default:
      return { handled: false, reason: `ignored:${event.type}` };
  }
}

async function findBookingIdBySession(sessionId: string) {
  const b = await prisma.booking.findFirst({
    where: { stripeSessionId: sessionId },
    select: { id: true },
  });
  return b?.id;
}
