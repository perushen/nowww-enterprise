import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { receiveStripeEvent } from "@/lib/payments";
import type Stripe from "stripe";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe webhook endpoint.
 *
 * Local:
 *   stripe listen --forward-to localhost:3000/api/webhooks/stripe
 *
 * Production:
 *   Dashboard → Webhooks → https://YOUR_DOMAIN/api/webhooks/stripe
 *   Events: checkout.session.completed, checkout.session.expired,
 *           checkout.session.async_payment_succeeded/failed,
 *           payment_intent.payment_failed, charge.refunded
 */
const _post = async (req: Request) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json(
      { error: "Stripe webhook not configured" },
      { status: 503 },
    );
  }

  const body = await req.text();
  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing stripe-signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, sig, secret);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid signature";
    console.error("[stripe.webhook] signature", message);
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    // The event is recorded before it is acted on, so a replay is visible and a
    // failed handler is recoverable rather than lost.
    const result = await receiveStripeEvent(event);
    console.info("[stripe.webhook]", event.type, event.id, result.status);
    return NextResponse.json({ received: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Handler failed";
    console.error("[stripe.webhook] handler", message);
    // 500 so Stripe retries
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = observed("/api/webhooks/stripe", _post);
