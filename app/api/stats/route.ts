import { getDashboardStats } from "@/lib/bookings";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await getDashboardStats();
    return jsonOk(data);
  } catch (err) {
    return jsonError(getErrorMessage(err, "Stats unavailable"), 500);
  }
}
