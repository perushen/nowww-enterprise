import { createBooking, isServiceType, listBookings } from "@/lib/bookings";
import { getErrorMessage, jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { getAdminSession } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BookingBody = {
  type?: string;
  pickup?: unknown;
  dropoff?: unknown;
  total?: number;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
  aiAgentLog?: unknown;
};

export async function POST(req: Request) {
  let body: BookingBody;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON body", 400);
  }

  // Commerce provenance and merchant assignment are written only by the signed-quote flow.
  const log = body.aiAgentLog;
  if (log && typeof log === "object" && ["source", "vendorId", "fulfillment", "items", "totalCents", "quoteId", "approvedAt"].some(key => key in log)) {
    return jsonError("Use the reviewed catalogue checkout for commerce orders", 400);
  }
  const type = body.type?.toUpperCase();
  if (!type || !isServiceType(type)) {
    return jsonError("type must be a valid ServiceType", 400);
  }

  const total = Number(body.total);
  if (!Number.isFinite(total) || total < 0) {
    return jsonError("total must be a non-negative number", 400);
  }

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return jsonError("Unauthorized", 401);
    const booking = await createBooking({
      type,
      total,
      userName: identity.name,
      userEmail: identity.email,
      userPhone: identity.phone,
      pickup: body.pickup as object | undefined,
      dropoff: body.dropoff as object | undefined,
      aiAgentLog: body.aiAgentLog as object | undefined,
    });
    return jsonCreated({ booking });
  } catch (err) {
    console.error("[api/bookings]", err);
    return jsonError(getErrorMessage(err, "Booking failed"), 500);
  }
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
