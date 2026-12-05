import { logEvent } from "@/lib/observability";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
import { whatsappConfigured } from "@/lib/messaging/whatsapp";
import { enqueueWhatsAppMessages, flushWhatsAppInbox } from "@/lib/messaging/whatsapp-queue";
import {
  isWhatsAppDeliveryForNumber, readInboundMessages, validWhatsAppSignature,
  whatsappInboundConfigured,
} from "@/lib/messaging/whatsapp-inbound";

const ROUTE = "/api/webhooks/whatsapp";

/** Persist first; after() is a fast path, never the only copy of an accepted message. */
export async function acceptWhatsAppWebhook(request: Request, requestId: string, schedule: (work: () => Promise<void>) => void) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!whatsappInboundConfigured() || !phoneNumberId) {
    return Response.json({ error: "Webhook not configured" }, { status: 503 });
  }
  const raw = await request.text();
  if (!validWhatsAppSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }
  const routing = {
    phoneNumberId,
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || undefined,
  };
  if (!isWhatsAppDeliveryForNumber(payload, routing)) {
    return Response.json({ received: true, messages: 0 });
  }
  const messages = readInboundMessages(payload, routing);
  if (messages.length && !whatsappConfigured()) {
    return Response.json({ error: "Reply channel not configured" }, { status: 503 });
  }
  let inserted: number;
  try {
    ({ inserted } = await enqueueWhatsAppMessages(messages));
  } catch {
    logEvent("error", "whatsapp_queue", { requestId, route: ROUTE, outcome: "inbox_unavailable" });
    // Meta still owns redelivery: nothing was acknowledged and no turn ran.
    return Response.json({ error: "Message storage unavailable" }, { status: 503 });
  }
  // The legacy receipt proves a routed signed delivery, including status
  // callbacks. A separate receipt proves newly stored customer work only.
  // Neither confirms a reply reached a handset.
  await Promise.all([
    recordWebhookReceipt("whatsapp", "delivery"),
    ...(inserted > 0 ? [recordWebhookReceipt("whatsapp:customer-inbound", "stored")] : []),
  ]);
  if (messages.length) schedule(async () => {
    try { await flushWhatsAppInbox(); } catch {
      logEvent("error", "whatsapp_queue", { requestId, route: ROUTE, outcome: "worker_failed" });
    }
  });
  return Response.json({ received: true, messages: messages.length });
}
