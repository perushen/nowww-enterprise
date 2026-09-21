import { resolveIdentity } from "@/lib/auth/identity";
import { CommerceError, confirmQuote, verifyQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { hasPayments } from "@/lib/env";
import { observed } from "@/lib/observed-route";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { getErrorReason, logEvent } from "@/lib/observability";
export const runtime = "nodejs";
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to place your order.", 401);
  try {
    const body = await readJsonObject(req);
    only(body, ["token", "confirmed"]);
    if (body.confirmed !== true) return jsonError("Confirm the collection order before continuing.", 400);
    if (!hasPayments()) return jsonError("Card checkout is unavailable. No order has been created.", 503);
    const quote = verifyQuote(body.token, identity.userId);
    const booking = await confirmQuote(quote);
    return jsonOk({ bookingId: booking.id, paymentStatus: booking.paymentStatus });
  } catch (error) {
    // As in /api/agent/quote: the customer sees only what was written for them.
    // "Catalogue changed. Review the updated prices before ordering." is a fact
    // they can act on; a Prisma connection error names our infrastructure. The
    // 409 is kept for both so no shipped client sees a status it has not seen.
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    if (error instanceof CommerceError) return jsonError(error.message, 409);
    logEvent("error", "agent_confirm_failed", { requestId: req.headers.get("x-request-id") ?? "unknown", route: "/api/agent/confirm", reason: getErrorReason(error) });
    return jsonError("We could not place that order. Nothing has been charged. Try again in a moment.", 409);
  }
}

export const POST = observed("/api/agent/confirm", _post);
