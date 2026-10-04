import { jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { logEvent, newRequestId } from "@/lib/observability";
import { PilotAccountError, linkStoreOwner } from "@/lib/pilot-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hand a pilot proposal store to its owner's own account, from the operator's
 * page instead of a terminal holding the production database's credentials.
 * Operators only. The rules are lib/pilot-accounts.ts: never an operator's or
 * a General's account, never a store that already has a real owner (there is
 * no override here; that stays on the command line, deliberately).
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  let body: { vendorId?: unknown; email?: unknown };
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  const vendorId = typeof body?.vendorId === "string" ? body.vendorId.trim() : "";
  const email = typeof body?.email === "string" ? body.email.slice(0, 200) : "";
  if (!vendorId || !email) return jsonError("Choose the store and enter the owner's email.", 400);
  try {
    const result = await linkStoreOwner({ vendorId, email });
    // Ids and outcome only: the email stays out of the logs.
    logEvent("info", "merchant.owner_linked", { requestId: newRequestId(), route: "/api/admin/go-live/link", method: "POST", status: 200, outcome: result.alreadyLinked ? "already_linked" : "linked" });
    return jsonOk({ ok: true, ...result });
  } catch (e) {
    if (e instanceof PilotAccountError) return jsonError(e.message, e.status);
    return jsonError("The owner could not be linked. Try again.", 500);
  }
}
