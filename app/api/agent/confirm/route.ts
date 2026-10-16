import { resolveIdentity } from "@/lib/auth/identity";
import { CommerceError, confirmQuote, verifyQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { hasPayments } from "@/lib/env";
import { observed } from "@/lib/observed-route";
import { enforceShared } from "@/lib/rate-limit-store";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { getErrorReason, logEvent } from "@/lib/observability";
export const runtime = "nodejs";
const _post = async (req: Request, _context: unknown, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to place your order.", 401);
  /**
   * The quote step is limited and this one was not, which is the wrong way
   * round: quoting reads a catalogue, confirming writes a booking, posts to the
   * ledger and starts a payment. The tighter of the two belongs here.
   *
   * Shared rather than in-process, because on a serverless deployment a
   * per-instance counter means the effective limit is the policy times however
   * many instances the caller's own traffic caused to exist.
   */
  const limited = await enforceShared(req, "checkout", identity.userId,
    "You have placed a lot of orders just now. Wait a moment and try again.");
  if (limited) return limited;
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
    // Explicit precondition rejection permits a fresh review. Unknown outcomes
    // must be distinguished so a lost acknowledgement cannot start a new order.
    if (error instanceof ValidationError) return jsonError(error.message, 400);
    if (error instanceof CommerceError) return jsonError(error.message, 409, { code: "confirmation_rejected" });
    logEvent("error", "agent_confirm_failed", { requestId, route: "/api/agent/confirm", reason: getErrorReason(error) });
    // A lost commit acknowledgement is not proof the transaction rolled back.
    // Retain the original signed quote and look up its deterministic booking ID.
    return jsonError("We could not verify the original order. Check your orders before starting another basket. Payment is not confirmed here.", 503, { code: "confirmation_unknown" });
  }
}

export const POST = observed("/api/agent/confirm", _post);
