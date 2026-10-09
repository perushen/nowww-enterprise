import { NextResponse } from "next/server";
import { readYocoEvent, validYocoSignature, yocoWebhookKey } from "@/lib/yoco";
import { handleYocoWebhook } from "@/lib/yoco-payments";
import { PaymentMismatchError } from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
import { scheduleWhatsAppPaymentDelivery } from "@/lib/messaging/whatsapp-payment-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const _post = async (request: Request) => {
  if (!yocoWebhookKey()) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 65536) return NextResponse.json({ error: "Event too large" }, { status: 413 });
  if (!validYocoSignature(raw, request.headers)) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  let event;
  try { event = readYocoEvent(JSON.parse(raw)); }
  catch { return NextResponse.json({ error: "Invalid event" }, { status: 400 }); }
  if (!event) return NextResponse.json({ received: true, ignored: true });
  try {
    const outcome = await handleYocoWebhook(event);
    // Only a matched, validated event proves this integration and mode. A test
    // or unrelated merchant notification can never establish live readiness.
    if (!outcome.ignored) await recordWebhookReceipt(`yoco:${event.payload.mode}`, event.type);
    scheduleWhatsAppPaymentDelivery();
    return NextResponse.json({ received: true, ...outcome });
  } catch (error) {
    if (error instanceof PaymentMismatchError) return NextResponse.json({ received: true, reviewRequired: true });
    return NextResponse.json({ error: "Event processing failed; retry required" }, { status: 500 });
  }
};
export const POST = observed("/api/webhooks/yoco", _post);
