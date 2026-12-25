import { scheduleWhatsAppPaymentDelivery } from "@/lib/messaging/whatsapp-payment-delivery";
import { NextResponse } from "next/server";
import { getErrorMessage } from "@/lib/api";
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
    // Reachable by anyone who can POST here, so the reply says only that it was
    // refused. The reason stays in the log.
    console.error("[stripe.webhook] signature", getErrorMessage(err, "signature verification failed"));
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    // The event is recorded before it is acted on, so a replay is visible and a
    // failed handler is recoverable rather than lost.
    const result = await receiveStripeEvent(event);
    if(event.livemode===true&&(event.data.object as {livemode?:unknown}).livemode===true&&result.status!=="NEEDS_REVIEW")scheduleWhatsAppPaymentDelivery();
    console.info("[stripe.webhook]", event.type, event.id, result.status);
    return NextResponse.json({ received: true, ...result });
  } catch (err) {
    console.error("[stripe.webhook] handler", getErrorMessage(err, "handler failed"));
    // 500 so Stripe retries. It reads the status, not the body.
    return NextResponse.json({ error: "Event processing failed; retry required" }, { status: 500 });
  }
}

export const POST = observed("/api/webhooks/stripe", _post);
