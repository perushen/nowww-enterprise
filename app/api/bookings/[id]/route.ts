import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { assignedJobForDriver } from "@/lib/driver-view";
import { merchantOverdue, pilotConfig } from "@/lib/pilot-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return jsonError("Unauthorized", 401);
    // Named fields, not `include`. A booking is read by the two people on
    // either end of a handover, and each is entitled to a little of the other
    // and nothing else: not the operator's private note about a General, and
    // not an email address, which is a login rather than a way to be met at a
    // door. Adding a column to Driver must not silently widen this.
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        driver: {
          select: {
            id: true, userId: true, vehicle: true, status: true, rideProduct: true,
            currentLat: true, currentLng: true, locationUpdatedAt: true,
            user: { select: { name: true } },
          },
        },
        // For the General's view: what they earn, and whose store it is.
        orderLines: { select: { lineTotalCents: true } },
        // The store's own address, for a customer collecting; only its
        // address line leaves (below), never the owner's profile record.
        vendor: { select: { businessName: true, user: { select: { address: true } } } },
      },
    });
    if (!booking) return jsonError("Booking not found", 404);

    const isOwner = identity.userId === booking.userId;
    const isAdmin = identity.role === "ADMIN";
    const isAssigned = identity.role === "DRIVER" && booking.driver?.userId === identity.userId;
    if (!isOwner && !isAdmin && !isAssigned) return jsonError("Booking not found", 404);
    const canSeeOtp = isOwner || isAdmin;

    // userId was selected to answer "is this General assigned?". It is an
    // account identifier and answers nothing for a reader, so it stops here.
    const storePlace = booking.vendor?.user?.address as { address?: unknown } | null | undefined;
    const scoped = {
      ...booking,
      vendor: booking.vendor ? { businessName: booking.vendor.businessName } : null,
      storeAddress: typeof storePlace?.address === "string" ? storePlace.address : null,
      driver: booking.driver && {
        id: booking.driver.id,
        vehicle: booking.driver.vehicle,
        status: booking.driver.status,
        rideProduct: booking.driver.rideProduct,
        currentLat: booking.driver.currentLat,
        currentLng: booking.driver.currentLng,
        locationUpdatedAt: booking.driver.locationUpdatedAt,
        user: booking.driver.user,
      },
    };

    // The General is given a name and a number to complete the handover, the
    // places, and the route and their own position for the map. The account
    // behind the customer, the payment references and the basket are not part
    // of the job (lib/driver-view.ts).
    const forDriver = () => {
      const log = booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog)
        ? (booking.aiAgentLog as { route?: unknown })
        : {};
      return { ...assignedJobForDriver(booking), driver: scoped.driver, aiAgentLog: log.route ? { route: log.route } : null };
    };

    // Derived on the server, from the same window the recovery sweep uses to
    // chase the store, so the customer is told the moment we are following up
    // and the page does not need to know the window or trust its own clock.
    const overdue = booking.paymentStatus === "PAID" && booking.merchantStatus === "PENDING" &&
      !["CANCELLED", "COMPLETED"].includes(booking.status) && Boolean(booking.vendorId) &&
      merchantOverdue(booking.paidAt, Date.now(), pilotConfig());

    return jsonOk({
      booking: canSeeOtp ? {...scoped,...(isOwner && booking.vendorId ? {pickupCode:undefined} : {}),merchantOverdue:overdue} : forDriver(),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}

/** Lifecycle updates use the scoped cancellation and General workflow endpoints. */
export async function PATCH() {
  return jsonError("Use the dedicated workflow endpoint; direct status edits are disabled", 405);
}
