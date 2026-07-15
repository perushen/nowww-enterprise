import { getDashboardStats } from "@/lib/bookings";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  try {
    const data = await getDashboardStats();
    return jsonOk(data);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Stats unavailable"), 500);
  }
}
