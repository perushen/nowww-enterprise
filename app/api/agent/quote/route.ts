import { resolveIdentity } from "@/lib/auth/identity";
import { CommerceError, prepareQuote, signQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { observed } from "@/lib/observed-route";
import { ValidationError, only, readJsonObject } from "@/lib/validate";
import { getErrorReason, logEvent } from "@/lib/observability";
export const runtime = "nodejs";
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to review and place your order.", 401);
  // A delivery quote prices a real road route, which is billed.
  const limited = enforce(req, "routing", identity.userId, "You have requested a lot of quotes. Wait a moment and try again.");
  if (limited) return limited;
  try {
    const body = await readJsonObject(req);
    only(body, ["items", "fulfillment", "destination"]);
    if (body.fulfillment === "delivery" && !body.destination) return jsonError("Choose a delivery address", 400);
    const quote = await prepareQuote(identity.userId, body.items, body.fulfillment === "delivery" ? (body.destination as never) : undefined);
    return jsonOk({ quote, token: signQuote(quote) });
  } catch (error) {
    // Only a message written for a person is shown to one. This used to return
    // `error.message` for anything at all, so a failed catalogue query answered
    // a signed-in caller with "Can't reach database server at
    // ep-...-pooler.eu-central-1.aws.neon.tech:5432" — measured, not supposed.
    // The reason still reaches the log with the request id, via observed().
    if (error instanceof CommerceError || error instanceof ValidationError) return jsonError(error.message, 400);
    logEvent("error", "agent_quote_failed", { requestId: req.headers.get("x-request-id") ?? "unknown", route: "/api/agent/quote", reason: getErrorReason(error) });
    return jsonError("We could not price that basket. Try again in a moment.", 400);
  }
}

export const POST = observed("/api/agent/quote", _post);
