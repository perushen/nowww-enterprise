import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { getAdminSession, requireAdminApi } from "@/lib/auth/admin";
import { notifyCustomer } from "@/lib/notifications";
import { logEvent, newRequestId } from "@/lib/observability";
import { goLiveReadiness, switchProposalLive } from "@/lib/proposal-go-live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Switch a pilot proposal store live (lib/proposal-go-live.ts).
 *
 * GET ?vendorId= shows every readiness check, passed or not. POST switches it,
 * and only when the operator has typed the store's name and every check
 * passes on the server. Operators only: from this moment customers pay the store.
 */

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const vendorId = new URL(req.url).searchParams.get("vendorId")?.trim();
  if (!vendorId) return jsonError("vendorId is required", 400);
  try {
    const readiness = await goLiveReadiness(vendorId);
    return readiness ? jsonOk(readiness) : jsonError("Merchant not found", 404);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Readiness could not be checked"), 500);
  }
}

export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  let body: { vendorId?: unknown; confirmName?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Send a JSON object.", 400);
  const vendorId = typeof body.vendorId === "string" ? body.vendorId.trim() : "";
  const typedName = typeof body.confirmName === "string" ? body.confirmName.slice(0, 200) : "";
  if (!vendorId) return jsonError("vendorId is required", 400);

  try {
    const result = await switchProposalLive({ vendorId, typedName, operator: session.email || "operator" });
    if (!result.ok) return jsonError(result.error, result.status, result.checks ? { checks: result.checks } : undefined);

    // Opaque ids and a count only; the store's name stays out of the logs.
    logEvent("info", "merchant.went_live", { requestId: newRequestId(), route: "/api/admin/go-live", method: "POST", status: 200, outcome: "went_live", count: result.hidden });
    await notifyCustomer({
      userId: result.userId,
      title: "Your store is live on NOWWW",
      body: result.hidden
        ? `Customers can order now. ${result.hidden} product${result.hidden === 1 ? " is" : "s are"} hidden until you save each with its real price.`
        : "Customers can order now.",
      type: "MERCHANT_LIVE",
      href: "/merchant",
    });
    return jsonOk({ ok: true, vendorId, businessName: result.businessName, hidden: result.hidden });
  } catch (err) {
    return jsonError(getErrorMessage(err, "The store could not be switched live"), 500);
  }
}
