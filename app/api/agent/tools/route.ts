import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { detectSafety, safetyResponse } from "@/lib/safety";
import { invokeTool, manifest, roleOf } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { getErrorReason, logEvent, newRequestId } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The agent's hands.
 *
 * `GET` is the manifest: what this caller is allowed to do, which of those need
 * confirmation, and what each one discloses. `POST` runs exactly one tool.
 *
 * Nothing here is a chat endpoint and nothing here calls a model. The concierge
 * decides what to ask for; this decides whether it is allowed, and the answer does
 * not depend on anything the model said about itself. That separation is why the
 * deterministic path still works with no model configured at all: a client can
 * call these tools directly.
 */

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  const limited = enforce(req, "publicRead", identity?.userId ?? null);
  if (limited) return limited;

  return jsonOk({
    role: roleOf(identity),
    tools: manifest(AGENT_TOOLS, identity),
    rules: [
      "A tool that is not in this list does not exist.",
      "Anything that changes state needs the customer's explicit confirmation and leaves an audit event.",
      "No tool can create an order, take a payment, dispatch an Admiral, or approve anybody.",
      "No tool returns a handover code, a phone number, an email address or a street address.",
      "Prices and availability come from the server. A tool never accepts a price from its caller.",
    ],
  });
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);

  let body: { tool?: unknown; args?: unknown; confirmed?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  // A consequential tool is a funnel step; a read is not. Counted separately so
  // reading your own orders cannot be starved by someone else's retries.
  const limited = enforce(
    req,
    body.confirmed === true ? "checkout" : "publicRead",
    identity?.userId ?? null,
  );
  if (limited) return limited;

  /**
   * Safety before anything else.
   *
   * Someone in danger must not wait on a tool call, and must never be handed a
   * shopping result. Checked on the arguments because that is the only free text
   * that reaches this endpoint.
   */
  const danger = detectSafety(JSON.stringify(body.args ?? {}).slice(0, 2000));
  if (danger) return jsonOk({ ok: false, mode: "safety", safety: safetyResponse(danger) });

  try {
    const result = await invokeTool(AGENT_TOOLS, body.tool, body.args, {
      identity,
      // Confirmation is the caller's, taken from the request and never inferred
      // from the tool's own arguments or from anything a model produced.
      confirmed: body.confirmed === true,
    });

    return result.ok
      ? jsonOk({ ok: true, tool: body.tool, data: result.data })
      : jsonError(result.reason, result.status, { tool: typeof body.tool === "string" ? body.tool : null });
  } catch (err) {
    // A tool that throws is a fault, not a refusal, and must not leak its internals.
    // Nor may the log: a database error quotes the arguments it failed on, and
    // raise_support's are a customer's own words. So the line goes through the
    // scrubbed, allow-listed logger rather than printing the raw error.
    logEvent("error", "agent_tool_failed", {
      requestId: newRequestId(req.headers.get("x-request-id")),
      route: "/api/agent/tools",
      outcome: typeof body.tool === "string" && Object.prototype.hasOwnProperty.call(AGENT_TOOLS, body.tool) ? body.tool : "unknown_tool",
      reason: getErrorReason(err),
    });
    return jsonError(getErrorMessage(err, "That did not work. Try again shortly."), 500);
  }
}
