import { scheduleWhatsAppPaymentDelivery } from "@/lib/messaging/whatsapp-payment-delivery";
import { NextResponse } from "next/server";
import { validPaystackSignature } from "@/lib/paystack";
import { handlePaystackWebhook } from "@/lib/paystack-payments";
import { PaymentMismatchError } from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
import { paystackMode } from "@/lib/env";
import { paystackWebhookReceiptScope } from "@/lib/paystack-webhook-evidence";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const _post = async (request: Request) => {
  if (!process.env.PAYSTACK_SECRET_KEY) return NextResponse.json({error:"Webhook not configured"},{status:503});
  const payload = await request.text();
  if (!validPaystackSignature(payload,request.headers.get("x-paystack-signature"))) return NextResponse.json({error:"Invalid signature"},{status:400});
  let event;
  try { event = JSON.parse(payload); if (!event || typeof event.event !== "string") throw new Error(); }
  catch { return NextResponse.json({error:"Invalid event"},{status:400}); }
  /**
   * A signed event got here, so the webhook is configured. That is evidence,
   * not an assertion, and it is recorded before the handler runs: a payload
   * this platform mishandles still proves the provider can reach it.
   *
   * PAYSTACK_WEBHOOK_CONFIGURED asks somebody to promise the same thing.
   * Nothing could check the promise, so an unset flag looked identical to a
   * webhook that was never set up, and a flag set too early silenced the
   * question entirely.
   */
  // Use the mode of the configured signing key, not a field from the event.
  // An old test receipt must never be accepted as proof of live delivery.
  const receiptScope = paystackWebhookReceiptScope(paystackMode());
  if (receiptScope) await recordWebhookReceipt(receiptScope, String(event.event));
  try { const outcome=await handlePaystackWebhook(event);
    if(outcome&&typeof outcome==="object"&&"reviewRequired" in outcome&&outcome.reviewRequired===true)return NextResponse.json({received:true,reviewRequired:true});
    if(paystackMode()==="live"&&!(outcome&&typeof outcome==="object"&&"testMode" in outcome&&outcome.testMode===true))scheduleWhatsAppPaymentDelivery(); return NextResponse.json({received:true}); }
  catch (error) {
    // Permanent mismatches are already in the operator review queue.
    if (error instanceof PaymentMismatchError) return NextResponse.json({received:true,reviewRequired:true});
    return NextResponse.json({error:"Event processing failed; retry required"},{status:500});
  }
}

export const POST = observed("/api/webhooks/paystack", _post);

