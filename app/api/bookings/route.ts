import { customerPaymentReviews,CustomerPaymentReviewUnavailable } from "@/lib/customer-payment-review";
import { collectionReadyForOwner } from "@/lib/customer-order-status";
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
 * - Default: own bookings only, even for an operator. Checkout belongs to the
 *   customer who placed the order, so an admin queue must not become "Your orders".
 * - Explicit scope=admin: all bookings for a verified operator (OTP stripped).
 * - Signed-in user: codes stripped too: the order's own
 *   page (/api/bookings/[id]) gives the customer their handover code, and a
 *   store order's pickup code is the store's, for the General, never theirs.
 * - Anonymous: empty list
 */
export async function GET(req: Request) {
  const response = await readBookings(req);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}

async function readBookings(req: Request) {
  const search = new URL(req.url).searchParams;
  const scope = search.get("scope") ?? "self";
  if (search.getAll("scope").length > 1 || !["self", "admin"].includes(scope)) return jsonError("Invalid order scope", 400);
  const rawTake = search.get("take") ?? "40";
  const take = Number(rawTake);
  if (search.getAll("take").length > 1 || !/^[1-9]\d*$/.test(rawTake) || !Number.isSafeInteger(take) || take > 100) return jsonError("Invalid order limit",400);

  try {
    const identity = await resolveIdentity(req);

    // The admin screen opts into its queue. The selector never grants access:
    // role ADMIN, the operator allowlist, or an explicit local demo must still
    // satisfy the same admin guard as the other operator endpoints.
    if (scope === "admin") {
      const admin = identity?.role === "ADMIN" ? { ok: true } : await getAdminSession(req);
      if (!admin.ok) return jsonError("Admin access required", identity ? 403 : 401);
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
    // Treat even a malformed repository result as unknown, not a private order list.
    if (rows.some(b=>b.userId !== identity.userId)) return jsonError("Could not verify your orders",503);
    // A General's position is the customer's to see only while that General is
    // on the job (the live map reads it from /api/drivers/live, which applies
    // the same rule). On every finished order in this list it was still their
    // current whereabouts, refreshed for as long as they keep driving. The
    // payment provider's references are for the operator, not this screen.
    const reviews=await customerPaymentReviews(identity.userId,rows.map(b=>b.id),rows);
    const bookings = rows.map((b) => ({
      ...b,
      paymentReview:reviews.get(b.id),
      canConfirmCollection: reviews.get(b.id)==="CLEAR"&&collectionReadyForOwner(b, identity.userId),
      stripeSessionId: undefined, stripePaymentIntentId: undefined, ozowTransactionId: undefined, ozowReference: undefined,
      driver: b.driver && (ACTIVE_TRIP.includes(b.status)
        ? b.driver
        : { id: b.driver.id, vehicle: b.driver.vehicle, user: b.driver.user }),
    }));
    return jsonOk({ bookings, scope: "self", ownerId: identity.userId, ...(identity.mode === "supabase" ? {authSubject: identity.supabaseId} : {}) });
  } catch (err) {
    if(err instanceof CustomerPaymentReviewUnavailable)return jsonError(err.message,503);
    return jsonError(getErrorMessage(err, "Failed to list bookings"), 500);
  }
}
