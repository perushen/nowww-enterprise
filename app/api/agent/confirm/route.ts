import { resolveIdentity } from "@/lib/auth/identity";
import { confirmQuote, verifyQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { hasPayments } from "@/lib/env";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to place your order.", 401);
  try {
    const body = await req.json();
    if (body?.confirmed !== true) return jsonError("Confirm the collection order before continuing.", 400);
    if (!hasPayments()) return jsonError("Card checkout is unavailable. No order has been created.", 503);
    const quote = verifyQuote(body.token, identity.userId);
    const booking = await confirmQuote(quote);
    return jsonOk({ bookingId: booking.id, paymentStatus: booking.paymentStatus });
  } catch (error) { return jsonError(error instanceof Error ? error.message : "Could not confirm order", 409); }
}

