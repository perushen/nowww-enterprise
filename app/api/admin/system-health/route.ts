import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { systemHealth } from "../_lib/system-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only: the recovery sweep, push queue and webhook receipts, for the operator's strip. */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  try {
    return jsonOk({ health: await systemHealth(), checkedAt: new Date().toISOString() });
  } catch (err) {
    return jsonError(getErrorMessage(err, "System health unavailable"), 500);
  }
}
