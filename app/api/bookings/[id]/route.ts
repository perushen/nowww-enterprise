import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { publicBookingForDriver } from "@/lib/otp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return jsonError("Unauthorized", 401);
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        driver: {
          include: { user: { select: { name: true } } },
        },
      },
    });
    if (!booking) return jsonError("Booking not found", 404);

    const isOwner = identity.userId === booking.userId;
    const isAdmin = identity.role === "ADMIN";
    const isAssigned = identity.role === "DRIVER" && booking.driver?.userId === identity.userId;
    if (!isOwner && !isAdmin && !isAssigned) return jsonError("Booking not found", 404);
    const canSeeOtp = isOwner || isAdmin;

    return jsonOk({
      booking: canSeeOtp ? {...booking,...(isOwner && booking.vendorId ? {pickupCode:undefined} : {})} : publicBookingForDriver(booking),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}

/** Lifecycle updates use the scoped cancellation and General workflow endpoints. */
export async function PATCH() {
  return jsonError("Use the dedicated workflow endpoint; direct status edits are disabled", 405);
}
