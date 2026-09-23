import { after, NextResponse } from "next/server";
import { logEvent } from "@/lib/observability";
import { observed } from "@/lib/observed-route";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
import { sendWhatsAppReply, whatsappConfigured } from "@/lib/messaging/whatsapp";
import { handleWhatsAppTurn } from "@/lib/messaging/whatsapp-turn";
import {
  type InboundMessage,
  readInboundMessages,
  validWhatsAppSignature,
  verificationChallenge,
  whatsappInboundConfigured,
} from "@/lib/messaging/whatsapp-inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Replies are composed after Meta has its 200, and one can wait on the model.
export const maxDuration = 60;

const ROUTE = "/api/webhooks/whatsapp";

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

const _post = async (request: Request, _context: unknown, requestId: string) => {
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
   * Answered after the response, not before it. Meta waits only briefly and
   * retries anything slow, and a reply can wait on the catalogue and the model;
   * answering first and replying afterwards is what keeps one message from
   * being answered twice. Nothing is replied to unless this deployment can
   * send, so a half-configured channel stays silent rather than half-working.
   */
  if (messages.length && whatsappConfigured()) after(() => answerAll(messages, requestId));

  return NextResponse.json({ received: true, messages: messages.length });
};

/**
 * One at a time, in the order they arrived, so "bread" and "and milk" are not
 * answered out of order.
 *
 * The log line says what happened and never to whom: no number, no text, and
 * not the provider's error, which echoes the number back.
 */
async function answerAll(messages: InboundMessage[], requestId: string) {
  for (const message of messages) {
    let reply: string;
    let acted = false;
    try {
      const turn = await handleWhatsAppTurn(message);
      reply = turn.text;
      acted = turn.acted;
    } catch (err) {
      // The error's name only: a database error's message can quote the row.
      logEvent("error", "whatsapp_turn", {
        requestId, route: ROUTE, outcome: "turn_failed",
        reason: err instanceof Error ? err.name : "unknown",
      });
      // Not "nothing happened": a failure part-way cannot promise that.
      reply = "Sorry, I couldn't answer that just now. Please try again in a minute.";
    }
    if (!reply) continue;
    const sent = await sendWhatsAppReply({ phone: message.from, text: reply });
    logEvent(sent.ok ? "info" : "warn", "whatsapp_reply", {
      requestId, route: ROUTE,
      outcome: sent.ok ? (acted ? "delivered_after_action" : "delivered") : sent.retryable ? "not_delivered_retryable" : "not_delivered",
      reason: sent.detail,
    });
  }
}

export const GET = observed(ROUTE, _get);
export const POST = observed(ROUTE, _post);
