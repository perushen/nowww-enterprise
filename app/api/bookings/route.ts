import { listBookings } from "@/lib/bookings";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { getAdminSession } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIVE_TRIP: string[] = ["ASSIGNED", "IN_PROGRESS", "ARRIVED"];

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
 * - Admin (role ADMIN, ADMIN_EMAILS operator, or public-admin demo): all bookings (OTP stripped)
 * - Signed-in user: own bookings only, codes stripped too: the order's own
 *   page (/api/bookings/[id]) gives the customer their handover code, and a
 *   store order's pickup code is the store's, for the General, never theirs.
 * - Anonymous: empty list
 */
export async function GET(req: Request) {
  const take = Math.min(
    100,
    Math.max(1, Number(new URL(req.url).searchParams.get("take") || 40)),
  );

  try {
    const identity = await resolveIdentity(req);

    // Anyone the admin guard admits sees all (OTP stripped): a platform ADMIN,
    // public-admin demo mode, and -- the case this used to miss -- a production
    // operator named in ADMIN_EMAILS whose account role is still USER. That
    // operator got {ok:true} with no reason, fell through to "self", and
    // /admin/orders showed them only their own orders. The same decision as
    // requireAdminApi, so the orders screen and every other admin route agree.
    const admin = identity?.role === "ADMIN" ? { ok: true } : await getAdminSession(req);
    if (admin.ok) {
      const bookings = await listBookings(take, { includeOtp: false });
      return jsonOk({ bookings, scope: "admin" });
    }

    if (!identity) {
      return jsonOk({ bookings: [], scope: "anonymous" });
    }

    const rows = await listBookings(take, {
      userId: identity.userId,
      includeOtp: false,
    });
    // A General's position is the customer's to see only while that General is
    // on the job (the live map reads it from /api/drivers/live, which applies
    // the same rule). On every finished order in this list it was still their
    // current whereabouts, refreshed for as long as they keep driving. The
    // payment provider's references are for the operator, not this screen.
    const bookings = rows.map((b) => ({
      ...b,
      stripeSessionId: undefined, stripePaymentIntentId: undefined, ozowTransactionId: undefined, ozowReference: undefined,
      driver: b.driver && (ACTIVE_TRIP.includes(b.status)
        ? b.driver
        : { id: b.driver.id, vehicle: b.driver.vehicle, user: b.driver.user }),
    }));
    return jsonOk({ bookings, scope: "self" });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Failed to list bookings"), 500);
  }
}
