import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { pilotConfig, dispatchExhausted, merchantOverdue } from "@/lib/pilot-config";
import { freshLocation } from "@/lib/dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What is happening right now.
 *
 * A supervised pilot needs one screen that answers "is anything stuck, and for
 * how long". Everything here is derived from state the system already records —
 * nothing is estimated, and an unknown is reported as unknown rather than
 * filled in with something plausible.
 */

const ACTIVE = ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] as const;

function ageSeconds(at: Date | null | undefined) {
  return at ? Math.floor((Date.now() - at.getTime()) / 1000) : null;
}

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const config = pilotConfig();
  const now = Date.now();

  try {
    const [activeRows, awaitingMerchantRows, awaitingDispatchRows, drivers, recentEvents, openOffers] =
      await Promise.all([
        prisma.booking.findMany({
          where: { status: { in: [...ACTIVE] } },
          orderBy: { lifecycleUpdatedAt: "asc" },
          take: 100,
          select: {
            id: true, type: true, status: true, fulfillment: true,
            totalCents: true, total: true, currency: true,
            pickup: true, dropoff: true, lifecycleUpdatedAt: true, pickupVerified: true,
            user: { select: { name: true } },
            vendor: { select: { businessName: true } },
            driver: {
              select: {
                id: true, vehicle: true, currentLat: true, currentLng: true,
                locationUpdatedAt: true, locationAccuracy: true,
                user: { select: { name: true } },
              },
            },
          },
        }),
        prisma.booking.findMany({
          where: {
            paymentStatus: "PAID", merchantStatus: "PENDING",
            status: { notIn: ["CANCELLED", "COMPLETED"] },
          },
          orderBy: { paidAt: "asc" },
          take: 50,
          select: {
            id: true, type: true, paidAt: true, totalCents: true, total: true,
            user: { select: { name: true } },
            vendor: { select: { businessName: true } },
          },
        }),
        prisma.booking.findMany({
          where: {
            status: "PENDING", paymentStatus: "PAID", dispatchReady: true,
            driverId: null, fulfillment: "delivery",
          },
          orderBy: { dispatchOpenedAt: "asc" },
          take: 50,
          select: {
            id: true, type: true, dispatchOpenedAt: true, dispatchWave: true,
            totalCents: true, total: true, pickup: true,
            user: { select: { name: true } },
          },
        }),
        prisma.driver.findMany({
          where: { approvalStatus: "APPROVED", status: { in: ["ONLINE", "BUSY"] } },
          take: 200,
          select: {
            id: true, status: true, vehicle: true, rideProduct: true,
            currentLat: true, currentLng: true,
            locationUpdatedAt: true, locationAccuracy: true,
            user: { select: { name: true } },
          },
        }),
        prisma.bookingEvent.findMany({
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true, bookingId: true, event: true, actorType: true,
            previousState: true, nextState: true, createdAt: true,
          },
        }),
        prisma.dispatchOffer.findMany({
          where: { status: "OFFERED", expiresAt: { gt: new Date() } },
          select: { bookingId: true },
        }),
      ]);

    const liveOfferCounts = new Map<string, number>();
    for (const offer of openOffers) {
      liveOfferCounts.set(offer.bookingId, (liveOfferCounts.get(offer.bookingId) ?? 0) + 1);
    }

    const active = activeRows.map((b) => {
      const gpsAge = ageSeconds(b.driver?.locationUpdatedAt);
      return {
        id: b.id, type: b.type, status: b.status, fulfillment: b.fulfillment,
        amountCents: b.totalCents ?? Math.round(b.total * 100), currency: b.currency,
        customer: b.user?.name ?? null,
        merchant: b.vendor?.businessName ?? null,
        pickup: (b.pickup as { address?: string } | null)?.address ?? null,
        dropoff: (b.dropoff as { address?: string } | null)?.address ?? null,
        pickupVerified: b.pickupVerified,
        inStateSeconds: ageSeconds(b.lifecycleUpdatedAt),
        driver: b.driver
          ? {
              name: b.driver.user?.name ?? null,
              vehicle: b.driver.vehicle,
              gpsAgeSeconds: gpsAge,
              // Freshness is a fact about the telemetry, not a guess about the
              // driver. Stale means the customer's map is not moving.
              gpsFresh: freshLocation(b.driver),
              accuracyMetres: b.driver.locationAccuracy,
            }
          : null,
        flags: [
          ...(b.driver && !freshLocation(b.driver) ? ["stale_gps"] : []),
          ...(!b.driver ? ["no_driver"] : []),
        ],
      };
    });

    const awaitingMerchant = awaitingMerchantRows.map((b) => ({
      id: b.id, type: b.type,
      merchant: b.vendor?.businessName ?? null,
      customer: b.user?.name ?? null,
      amountCents: b.totalCents ?? Math.round(b.total * 100),
      waitingSeconds: ageSeconds(b.paidAt),
      overdue: merchantOverdue(b.paidAt, now, config),
    }));

    const awaitingDispatch = awaitingDispatchRows.map((b) => ({
      id: b.id, type: b.type,
      customer: b.user?.name ?? null,
      amountCents: b.totalCents ?? Math.round(b.total * 100),
      pickup: (b.pickup as { address?: string } | null)?.address ?? null,
      wave: b.dispatchWave,
      liveOffers: liveOfferCounts.get(b.id) ?? 0,
      waitingSeconds: ageSeconds(b.dispatchOpenedAt),
      // Exhausted means the next sweep will cancel and refund it.
      exhausted: dispatchExhausted(b.dispatchOpenedAt, now, config),
    }));

    const fleet = drivers.map((d) => ({
      id: d.id,
      name: d.user?.name ?? null,
      vehicle: d.vehicle,
      category: d.rideProduct,
      status: d.status,
      gpsAgeSeconds: ageSeconds(d.locationUpdatedAt),
      gpsFresh: freshLocation(d),
    }));

    return jsonOk({
      active,
      awaitingMerchant,
      awaitingDispatch,
      fleet: {
        drivers: fleet,
        online: fleet.filter((d) => d.status === "ONLINE").length,
        busy: fleet.filter((d) => d.status === "BUSY").length,
        // An online driver with stale GPS is invisible to dispatch: they will
        // never be offered anything, and they probably do not know it.
        staleGps: fleet.filter((d) => d.status === "ONLINE" && !d.gpsFresh).length,
      },
      attention: {
        staleGpsOnActiveTrips: active.filter((b) => b.flags.includes("stale_gps")).length,
        merchantsOverdue: awaitingMerchant.filter((b) => b.overdue).length,
        dispatchExhausted: awaitingDispatch.filter((b) => b.exhausted).length,
        awaitingDispatch: awaitingDispatch.length,
        activeTrips: active.length,
      },
      recentEvents,
      config,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Live operations unavailable"), 500);
  }
}
