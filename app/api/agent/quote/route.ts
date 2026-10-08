import { resolveIdentity } from "@/lib/auth/identity";
import { CommerceError, prepareQuote, signQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { enforceShared } from "@/lib/rate-limit-store";
import { observed } from "@/lib/observed-route";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { getErrorReason, logEvent } from "@/lib/observability";
export const runtime = "nodejs";
const _post = async (req: Request, _context: unknown, requestId: string) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to review and place your order.", 401);
  // A delivery quote prices a real road route, which is billed. Counted on the
  // shared counter for the same reason /api/transport/quote is: per-instance,
  // the effective ceiling is twenty times however many instances the caller's
  // own traffic has caused to exist, which is not a ceiling.
  const limited = await enforceShared(req, "routing", identity.userId, "You have requested a lot of quotes. Wait a moment and try again.");
  if (limited) return limited;
  try {
    const body = await readJsonObject(req);
    only(body, ["items", "fulfillment", "destination", "cartVersion"]);
    if (body.fulfillment === "delivery" && !body.destination) return jsonError("Choose a delivery address", 400);
    if (!Number.isSafeInteger(body.cartVersion) || (body.cartVersion as number) < 0) return jsonError("Reload your basket before reviewing an order.", 409);
    const quote = await prepareQuote(identity.userId, body.items, body.fulfillment === "delivery" ? (body.destination as never) : undefined, body.cartVersion as number);
    return jsonOk({ quote, token: signQuote(quote) });
  } catch (error) {
    // Only a message written for a person is shown to one. This used to return
    // `error.message` for anything at all, so a failed catalogue query answered
    // a signed-in caller with "Can't reach database server at
    // ep-...-pooler.eu-central-1.aws.neon.tech:5432" — measured, not supposed.
    // The reason still reaches the log with the request id, via observed().
    if (error instanceof CommerceError || error instanceof ValidationError) return jsonError(error.message, 400);
    logEvent("error", "agent_quote_failed", { requestId, route: "/api/agent/quote", reason: getErrorReason(error) });
    return jsonError("We could not price that basket. Try again in a moment.", 400);
  }
}

export const POST = observed("/api/agent/quote", _post);
