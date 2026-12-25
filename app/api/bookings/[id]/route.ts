import { isTestPaymentStatus } from "@/lib/test-payment";
import { customerPaymentReviews,CustomerPaymentReviewUnavailable } from "@/lib/customer-payment-review";
import { collectionReadyForOwner } from "@/lib/customer-order-status";
import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { areaOf, assignedJobForDriver } from "@/lib/driver-view";
import { merchantOverdue, pilotConfig } from "@/lib/pilot-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The stages in which a General is on the way or at the door for this booking. */
const ACTIVE_TRIP: string[] = ["ASSIGNED", "IN_PROGRESS", "ARRIVED"];

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, params: Params) {
  const response = await readBooking(req,params);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}

async function readBooking(req: Request, { params }: Params) {
  const scope = new URL(req.url).searchParams.getAll("scope");
  if (scope.length > 1 || (scope.length === 1 && scope[0] !== "self")) return jsonError("Invalid order scope",400);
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
    if (!booking || booking.id !== id) return jsonError("Booking not found", 404);

    const isOwner = identity.userId === booking.userId;
    const isAdmin = identity.role === "ADMIN";
    const isAssigned = identity.role === "DRIVER" && booking.driver?.userId === identity.userId;
    if (!isOwner && (scope[0] === "self" || (!isAdmin && !isAssigned))) return jsonError("Booking not found", 404);
    const canSeeOtp = isOwner || isAdmin;
    const paymentReview=isOwner?(await customerPaymentReviews(identity.userId,[id],[booking])).get(id):undefined;
    const held=isOwner&&(paymentReview!=="CLEAR"||isTestPaymentStatus(booking.paymentStatus));

    // userId was selected to answer "is this General assigned?". It is an
    // account identifier and answers nothing for a reader, so it stops here.
    const storePlace = booking.vendor?.user?.address as { address?: unknown } | null | undefined;
    // The General's position and availability are the customer's only while
    // the General is on this job. Once it is finished or cancelled they are
    // the live whereabouts of a person who has gone home: any past order used
    // to keep showing where they are now, indefinitely.
    const onTrip = ACTIVE_TRIP.includes(booking.status);
    const scoped = {
      ...booking,
      vendor: booking.vendor ? { businessName: booking.vendor.businessName } : null,
      storeAddress: typeof storePlace?.address === "string" ? storePlace.address : null,
      driver: booking.driver && {
        id: booking.driver.id,
        vehicle: booking.driver.vehicle,
        rideProduct: booking.driver.rideProduct,
        user: booking.driver.user,
        ...(onTrip ? {
          status: booking.driver.status,
          currentLat: booking.driver.currentLat,
          currentLng: booking.driver.currentLng,
          locationUpdatedAt: booking.driver.locationUpdatedAt,
        } : {}),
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
      const job = assignedJobForDriver(booking);
      if (onTrip) return { ...job, driver: scoped.driver, aiAgentLog: log.route ? { route: log.route } : null };
      // A finished or cancelled job is no longer one this General holds, so the
      // customer's number, their door and the route to it are not theirs to keep
      // reading: the area is enough to recognise the job in their history.
      const area = (place: { address?: string } | null) => place ? { address: areaOf(place.address) } : null;
      return {
        ...job,
        user: job.user ? { name: job.user.name, phone: null } : null,
        pickup: booking.vendorId ? job.pickup : area(job.pickup),
        dropoff: area(job.dropoff),
        driver: scoped.driver,
        aiAgentLog: null,
      };
    };

    // Derived on the server, from the same window the recovery sweep uses to
    // chase the store, so the customer is told the moment we are following up
    // and the page does not need to know the window or trust its own clock.
    const overdue = booking.paymentStatus === "PAID" && booking.merchantStatus === "PENDING" &&
      !["CANCELLED", "COMPLETED"].includes(booking.status) && Boolean(booking.vendorId) &&
      merchantOverdue(booking.paidAt, Date.now(), pilotConfig());

    // The payment provider's own references are for the operator reconciling a
    // charge, not for the customer's screen: nothing a customer does needs them.
    const ownerOnly = isOwner && (!isAdmin || scope[0] === "self")
      ? { stripeSessionId: undefined, stripePaymentIntentId: undefined, ozowTransactionId: undefined, ozowReference: undefined }
      : {};
    return jsonOk({
      scope: isOwner ? "self" : isAdmin ? "admin" : "driver",
      ...(isOwner ? {ownerId: identity.userId, ...(identity.mode === "supabase" ? {authSubject: identity.supabaseId} : {})} : {}),
      booking: canSeeOtp ? {...scoped,...ownerOnly,...(isOwner?{paymentReview}:{}),...(held?{otpCode:undefined,pickupCode:undefined}:{}),...(isOwner && booking.vendorId ? {pickupCode:undefined} : {}),...(isOwner && booking.fulfillment === "collection" ? {otpCode:undefined,pickupCode:undefined} : {}),merchantOverdue:!held&&overdue,canConfirmCollection:!held&&collectionReadyForOwner(booking,identity.userId)} : forDriver(),
    });
  } catch (err) {
    if(err instanceof CustomerPaymentReviewUnavailable)return jsonError(err.message,503);
    return jsonError(getErrorMessage(err), 500);
  }
}

/** Lifecycle updates use the scoped cancellation and General workflow endpoints. */
export async function PATCH() {
  return jsonError("Use the dedicated workflow endpoint; direct status edits are disabled", 405);
}
