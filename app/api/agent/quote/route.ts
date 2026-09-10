import { resolveIdentity } from "@/lib/auth/identity";
import { prepareQuote, signQuote } from "@/lib/agent-commerce";
import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
export const runtime = "nodejs";
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Sign in to review and place your order.", 401);
  // A delivery quote prices a real road route, which is billed.
  const limited = enforce(req, "routing", identity.userId, "You have requested a lot of quotes. Wait a moment and try again.");
  if (limited) return limited;
  try {
    const body = await req.json();
    if (body?.fulfillment === "delivery" && !body.destination) return jsonError("Choose a delivery address",400);
    const quote = await prepareQuote(identity.userId, body?.items, body?.fulfillment === "delivery" ? body.destination : undefined);
    return jsonOk({ quote, token: signQuote(quote) });
  } catch (error) { return jsonError(error instanceof Error ? error.message : "Could not prepare quote", 400); }
}

