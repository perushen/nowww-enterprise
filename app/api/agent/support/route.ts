import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { invokeTool } from "@/lib/agent/contract";
import { AGENT_TOOLS } from "@/lib/agent/tools";
import { checkActionFields, NoahActionError, prepareSupportAction, readSupportActionBody, verifySupportAction } from "@/lib/noah/support-action";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(data: unknown, status = 200) { return jsonOk(data, { status, headers: { "Cache-Control": "no-store" } }); }
function errorResponse(error: unknown) { return response({ error: error instanceof NoahActionError ? error.message : "Support could not confirm the result. Check the original request before trying again.", outcome: error instanceof NoahActionError ? "rejected" : "unknown" }, error instanceof NoahActionError ? error.status : 503); }

/** Recovery is read-only and owner-scoped; opaque action IDs grant no access. */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return response({ error: "Sign in to check your support request." }, 401);
  const limited = enforce(req, "publicRead", identity.userId);
  if (limited) return limited;
  const operationId = new URL(req.url).searchParams.get("operationId") ?? "";
  if (!/^noah_support_[a-f0-9]{64}$/.test(operationId)) return response({ error: "Invalid support request reference." }, 400);
  try {
    const receipt = await prisma.supportCase.findFirst({ where: { id: operationId, raisedById: identity.userId }, select: { id: true, reference: true, status: true } });
    return receipt ? response({ receipt: { operationId: receipt.id, reference: receipt.reference, status: receipt.status } }) : response({ error: "This request has not been found. Its outcome may still be pending.", outcome: "unknown" }, 404);
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  // Browser cookie calls must originate from this app; native bearer calls may
  // omit Origin. No permissive CORS is supplied.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return jsonError("Unsupported request origin.", 403);
  const identity = await resolveIdentity(req);
  if (!identity) return response({ error: "Sign in to review a support report." }, 401);
  const limited = enforce(req, "publicRead", identity.userId);
  if (limited) return limited;
  try {
    const body = await readSupportActionBody(req);
    if (body.operation === "prepare") {
      checkActionFields(body, ["operation", "args"]);
      return response({ draft: await prepareSupportAction(body.args, identity) });
    }
    checkActionFields(body, ["operation", "token", "confirmed"]);
    if (body.operation !== "confirm" || body.confirmed !== true) throw new NoahActionError("Review the report and explicitly confirm submission.", 428);
    const action = verifySupportAction(body.token, identity);
    const submissionLimit = enforce(req, "support", identity.userId);
    if (submissionLimit) return submissionLimit;
    const result = await invokeTool(AGENT_TOOLS, "open_support_case", action.args, { identity, confirmed: true, operationId: action.operationId });
    if (!result.ok) return response({ error: result.reason, outcome: "rejected" }, result.status);
    const data = result.data as { reference: string; safetyNotice?: string };
    // Status is read from the canonical row, including after a duplicate retry.
    const receipt = await prisma.supportCase.findFirst({ where: { id: action.operationId, raisedById: identity.userId }, select: { status: true } });
    if (!receipt) throw new Error("Support receipt unavailable");
    return response({ receipt: { operationId: action.operationId, reference: data.reference, status: receipt.status }, ...(data.safetyNotice ? { safetyNotice: data.safetyNotice } : {}) });
  } catch (error) { return errorResponse(error); }
}
