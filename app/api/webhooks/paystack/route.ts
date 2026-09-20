import { NextResponse } from "next/server";
import { validPaystackSignature } from "@/lib/paystack";
import { handlePaystackWebhook } from "@/lib/paystack-payments";
import { PaymentMismatchError } from "@/lib/payments";
import { observed } from "@/lib/observed-route";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const _post = async (request: Request) => {
  if (!process.env.PAYSTACK_SECRET_KEY) return NextResponse.json({error:"Webhook not configured"},{status:503});
  const payload = await request.text();
  if (!validPaystackSignature(payload,request.headers.get("x-paystack-signature"))) return NextResponse.json({error:"Invalid signature"},{status:400});
  let event;
  try { event = JSON.parse(payload); if (!event || typeof event.event !== "string") throw new Error(); }
  catch { return NextResponse.json({error:"Invalid event"},{status:400}); }
  try { await handlePaystackWebhook(event); return NextResponse.json({received:true}); }
  catch (error) {
    // Permanent mismatches are already in the operator review queue.
    if (error instanceof PaymentMismatchError) return NextResponse.json({received:true,reviewRequired:true});
    return NextResponse.json({error:"Event processing failed; retry required"},{status:500});
  }
}

export const POST = observed("/api/webhooks/paystack", _post);
