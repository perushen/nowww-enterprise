import { jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { logEvent, newRequestId } from "@/lib/observability";
import { PilotAccountError, confirmStorePickup } from "@/lib/pilot-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Record that someone stood at the shop door and the pickup pin is right.
 * Generals are sent to it, so the operator says so explicitly (`confirmed`);
 * it is cleared by itself when the store moves the pin. Operators only.
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  let body: { vendorId?: unknown; confirmed?: unknown };
  try { body = await req.json(); } catch { return jsonError("Invalid JSON", 400); }
  const vendorId = typeof body?.vendorId === "string" ? body.vendorId.trim() : "";
  if (!vendorId) return jsonError("Choose the store.", 400);
  if (body.confirmed !== true) return jsonError("Confirm that someone stood at the shop door and the pin is right.", 400);
  try {
    const place = await confirmStorePickup(vendorId);
    logEvent("info", "merchant.pickup_confirmed", { requestId: newRequestId(), route: "/api/admin/go-live/pickup", method: "POST", status: 200, outcome: "confirmed" });
    return jsonOk({ ok: true, businessName: place.businessName, address: place.address });
  } catch (e) {
    if (e instanceof PilotAccountError) return jsonError(e.message, e.status);
    return jsonError("The pickup could not be confirmed. Try again.", 500);
  }
}
