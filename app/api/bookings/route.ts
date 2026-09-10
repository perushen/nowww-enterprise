import { listBookings } from "@/lib/bookings";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { getAdminSession } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Creating an order here is gone.
 *
 * This endpoint took `total` from the request body, so a customer set the price
 * of their own order and then paid that amount. It was the last path that did:
 * every real flow now goes through a server-priced, HMAC-signed quote that is
 * re-validated against the catalogue or a live road route at confirmation.
 *
 * It is refused rather than deleted so an old client gets an explanation
 * instead of a 404 that looks like an outage.
 */
export function POST() {
  return jsonError(
    "Orders are created from a reviewed quote. Use /api/agent/quote then /api/agent/confirm for catalogue orders, or /api/transport/quote then /api/transport/confirm for rides and parcels.",
    405,
  );
}

/**
 * List bookings (enterprise-scoped):
 * - Admin / public-admin: all bookings (OTP stripped)
 * - Signed-in user: own bookings only (OTP kept for active handover)
 * - Anonymous: empty list
 */
export async function GET(req: Request) {
  const take = Math.min(
    100,
    Math.max(1, Number(new URL(req.url).searchParams.get("take") || 40)),
  );

  try {
    const identity = await resolveIdentity(req);

    // Signed-in platform admin always sees all (OTP stripped)
    if (identity?.role === "ADMIN") {
      const bookings = await listBookings(take, { includeOtp: false });
      return jsonOk({ bookings, scope: "admin" });
    }

    // Explicit public-admin demo mode (local / ENTERPRISE_DEMO only)
    const admin = await getAdminSession(req);
    if (admin.ok && admin.reason === "public_admin") {
      const bookings = await listBookings(take, { includeOtp: false });
      return jsonOk({ bookings, scope: "admin" });
    }

    if (!identity) {
      return jsonOk({ bookings: [], scope: "anonymous" });
    }

    const bookings = await listBookings(take, {
      userId: identity.userId,
      includeOtp: true,
    });
    return jsonOk({ bookings, scope: "self" });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Failed to list bookings"), 500);
  }
}
