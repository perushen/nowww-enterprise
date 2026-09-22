import { NextResponse } from "next/server";
import { observed } from "@/lib/observed-route";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
import {
  readInboundMessages,
  validWhatsAppSignature,
  verificationChallenge,
  whatsappInboundConfigured,
} from "@/lib/messaging/whatsapp-inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Messages from WhatsApp.
 *
 * Anyone can find this URL, so the signature is verified against the raw body
 * before a field is read. Parsing first would mean acting on a shape somebody
 * else chose.
 *
 * It answers 200 to anything it accepts, including a message it decides not to
 * act on. Meta retries a non-2xx with growing backoff and eventually disables
 * the subscription, so a reply this platform cannot compose must not be
 * reported as a delivery failure -- the delivery worked.
 */

const _get = async (request: Request) => {
  // Meta's handshake when the webhook URL is first registered.
  const challenge = verificationChallenge(new URL(request.url).searchParams);
  if (!challenge) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(challenge, {
    status: 200,
    headers: { "content-type": "text/plain", "cache-control": "no-store" },
  });
};

const _post = async (request: Request) => {
  if (!whatsappInboundConfigured()) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  const raw = await request.text();
  if (!validWhatsAppSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  // A signed delivery arrived, so the webhook is configured. Evidence rather
  // than a flag, the same way the payment webhook proves itself.
  await recordWebhookReceipt("whatsapp", "inbound");

  const messages = readInboundMessages(payload);
  /**
   * Nothing answers yet. The transport and its identity rules land first,
   * because who is on the other end decides what Noah may do for them, and
   * that question is worth settling before anything can act on an answer.
   *
   * Accepted rather than refused: Meta disables a subscription that keeps
   * failing, and these deliveries are genuinely fine.
   */
  return NextResponse.json({ received: true, messages: messages.length });
};

export const GET = observed("/api/webhooks/whatsapp", _get);
export const POST = observed("/api/webhooks/whatsapp", _post);
