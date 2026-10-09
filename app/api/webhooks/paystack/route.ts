import { scheduleWhatsAppPaymentDelivery } from "@/lib/messaging/whatsapp-payment-delivery";
import { NextResponse } from "next/server";
import { validPaystackSignature } from "@/lib/paystack";
import { handlePaystackWebhook } from "@/lib/paystack-payments";
import { PaymentMismatchError } from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { recordWebhookReceipt } from "@/lib/webhook-receipt";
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
  await recordWebhookReceipt("paystack", String(event.event));
  try {
    const outcome = await handlePaystackWebhook(event);
    // Reachability is not commerce proof. Only a matched authoritative settled
    // charge/full refund qualifies, scoped to its own provider mode.
    if (outcome && typeof outcome === "object" && "verified" in outcome && outcome.verified === true &&
        "testMode" in outcome && typeof outcome.testMode === "boolean") {
      await recordWebhookReceipt(`paystack:${outcome.testMode ? "test" : "live"}`, String(event.event));
    }
    scheduleWhatsAppPaymentDelivery(); return NextResponse.json({received:true});
  }
  catch (error) {
    // Permanent mismatches are already in the operator review queue.
    if (error instanceof PaymentMismatchError) return NextResponse.json({received:true,reviewRequired:true});
    return NextResponse.json({error:"Event processing failed; retry required"},{status:500});
  }
}

export const POST = observed("/api/webhooks/paystack", _post);
