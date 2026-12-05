import { cashPrepickupIssue } from "@/lib/cash-live/prepickup-window";
import { NO_ACCEPTANCE_REASON, pendingRidePhase, type RideRequestPhase } from "@/lib/ride/request-progress";
import { passengerIntakeAllowed } from "@/lib/ride/passenger-release";
import { passengerPickupState } from "@/lib/ride/passenger-pickup";
import { LIVE_CASH_PROVIDER } from "@/lib/cash-live/policy";
import { CASH_REHEARSAL_PROVIDER, loopbackCashRequest } from "@/lib/cash-rehearsal";
import { authenticatedCashScope } from "@/lib/auth/cash-session";
import { verifiedRehearsalRole } from "@/lib/auth/rehearsal-session";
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
            currentLat: true, currentLng: true, locationUpdatedAt: true, locationAccuracy: true,
            plate: true, approvalStatus: true,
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
    const cashTest = booking.paymentProvider === CASH_REHEARSAL_PROVIDER;
    const cashLive = booking.paymentProvider === LIVE_CASH_PROVIDER;
    if (cashLive && identity.mode !== "supabase") return jsonError("Booking not found",404);
    // The test PIN is not data for Ops or a General, and the customer only
    // sees it at arrival. Enforce at the response boundary, not in JSX.
    const log = booking.aiAgentLog && typeof booking.aiAgentLog==="object" && !Array.isArray(booking.aiAgentLog)
      ? booking.aiAgentLog : {};
    const cashRecord=log.liveCash && typeof log.liveCash==="object" && !Array.isArray(log.liveCash) ? log.liveCash : {};
    const cashReturnState=cashLive && ["REQUESTED","RECEIVED","CLOSED"].includes(String(cashRecord.returnState))
      ? String(cashRecord.returnState) : undefined;
    const cashHandoverHold=cashLive&&booking.paymentStatus==="UNPAID"&&
      ["HANDOVER_REVIEW","TENDER_RETURNED"].includes(String(cashRecord.exceptionState));
    const cashOffer=log.liveCash && cashRecord.offer && typeof cashRecord.offer==="object" && !Array.isArray(cashRecord.offer)
      ? cashRecord.offer : {};
    const cashWindowIssue=cashLive && isOwner && !cashReturnState ? cashPrepickupIssue({
      status:booking.status,paymentStatus:booking.paymentStatus,merchantStatus:booking.merchantStatus,
      custody:cashRecord.custody,selectedAt:cashRecord.selectedAt,merchantAcceptedAt:cashRecord.merchantAcceptedAt,
      merchantReadyAt:cashRecord.merchantReadyAt,activeOfferUntil:cashOffer.expiresAt,now:Date.now(),
    }) : undefined;
    const showCashPin = isOwner && booking.status === "ARRIVED" && booking.paymentStatus === "UNPAID" && !cashReturnState && !cashHandoverHold;
    const cashScope = cashTest && isOwner ? authenticatedCashScope(req) : null;

    // userId was selected to answer "is this General assigned?". It is an
    // account identifier and answers nothing for a reader, so it stops here.
    const storePlace = booking.vendor?.user?.address as { address?: unknown } | null | undefined;
    // The General's position and availability are the customer's only while
    // the General is on this job. Once it is finished or cancelled they are
    // the live whereabouts of a person who has gone home: any past order used
    // to keep showing where they are now, indefinitely.
    const onTrip = ACTIVE_TRIP.includes(booking.status) && !cashReturnState;
    const ridePickup = booking.type === "RIDE" && isOwner ? (passengerIntakeAllowed(booking.aiAgentLog) ? passengerPickupState(booking) : "paused") : undefined;
    const scoped = {
      ...booking,
      ...(booking.type === "RIDE" ? { pickupCode:undefined, otpCode:ridePickup === "near_pickup" ? booking.otpCode : undefined, ridePickup } : {}),
      cashRehearsal: cashTest && isOwner && (loopbackCashRequest(req) || Boolean(cashScope?.bookingId===booking.id && cashScope && verifiedRehearsalRole(identity,cashScope.subjects)==="USER")),
      ...(cashTest || cashLive ? {pickupCode:undefined,otpCode:showCashPin?booking.otpCode:undefined} : {}),
      ...(cashLive ? {cashLive:true,cashReturnState,cashHandoverHold,cashWindowIssue,
        // Do not expose cash agreement terms, offer scopes or custody references.
        aiAgentLog: booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog)
          ? { route: booking.aiAgentLog.route, fulfillment: booking.fulfillment }
          : null} : {}),
      vendor: booking.vendor ? { businessName: booking.vendor.businessName } : null,
      storeAddress: typeof storePlace?.address === "string" ? storePlace.address : null,
      driver: booking.driver && {
        id: booking.driver.id,
        vehicle: booking.driver.vehicle,
        rideProduct: booking.driver.rideProduct,
        ...(booking.type==="RIDE" && isOwner && onTrip && booking.driver.approvalStatus==="APPROVED" && booking.driver.plate?.trim() ? { plate:booking.driver.plate } : {}),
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
    const ownerOnly = isOwner && !isAdmin
      ? { stripeSessionId: undefined, stripePaymentIntentId: undefined, ozowTransactionId: undefined, ozowReference: undefined }
      : {};
    let rideRequestPhase: RideRequestPhase | undefined;
    if (isOwner && booking.type === "RIDE" && !booking.driverId) {
      if (booking.status === "PENDING") {
        rideRequestPhase = pendingRidePhase({
          paymentStatus: booking.paymentStatus,
          dispatchReady: booking.dispatchReady,
          opened: Boolean(booking.dispatchOpenedAt),
          allowed: passengerIntakeAllowed(booking.aiAgentLog),
        });
      } else if (booking.status === "CANCELLED") {
        const event = await prisma.bookingEvent.findFirst({
          where: { bookingId: id, event: "CANCELLED", actorType: "SYSTEM",
            metadata: { path: ["reason"], equals: NO_ACCEPTANCE_REASON } },
          select: { id: true },
        });
        if (event) rideRequestPhase = "no_match";
      }
    }
    return jsonOk({
      booking: canSeeOtp ? {...scoped,...ownerOnly,...(isOwner && booking.vendorId ? {pickupCode:undefined} : {}),merchantOverdue:overdue,...(rideRequestPhase?{rideRequestPhase}:{})} : forDriver(),
    },{headers:{"Cache-Control":"private, no-store"}});
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}

/** Lifecycle updates use the scoped cancellation and General workflow endpoints. */
export async function PATCH() {
  return jsonError("Use the dedicated workflow endpoint; direct status edits are disabled", 405);
}
