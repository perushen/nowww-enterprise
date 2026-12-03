import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { freshLocation, nearPickup } from "@/lib/dispatch";
import { haversineKm } from "@/lib/ride/geo";
import { pilotConfig, waveRadiusKm } from "@/lib/pilot-config";
import { recordBookingEvent } from "@/lib/booking-events";
import { withinTransportServiceArea } from "@/lib/service-area";
import { createNotifications, scheduleNotificationDelivery } from "@/lib/notifications";
import { evaluateDriverDocumentExpiry, expiryDocumentSelect } from "@/lib/driver-document-expiry";

/**
 * Offers, with deadlines.
 *
 * The point of an offer is that it can lapse. A pull model where every eligible
 * driver sees every job has no way to say "nobody took it", which is why an
 * unwanted order could sit forever showing "finding a driver".
 */

export type OfferCandidate = {
  id: string;
  userId: string;
  currentLat: number | null;
  currentLng: number | null;
  locationUpdatedAt: Date | null;
  locationAccuracy: number | null;
};

/** Live means offered, not yet answered, and not yet past its deadline. */
export async function liveOffers(bookingId: string, now = new Date(), db: Pick<Prisma.TransactionClient, "dispatchOffer"> = prisma) {
  return db.dispatchOffer.findMany({
    where: { bookingId, status: "OFFERED", expiresAt: { gt: now } },
    select: { id: true, driverId: true, wave: true, expiresAt: true },
  });
}

/**
 * Whether this driver may claim this booking.
 *
 * A driver needs a current offer once timed dispatch has begun. Expired or
 * declined offers do not turn into an open invitation; recovery opens a fresh
 * wave. The legacy pull feed stays available only for jobs never offered.
 */
export async function mayClaim(bookingId: string, driverId: string, now = new Date(), db: Pick<Prisma.TransactionClient, "dispatchOffer"> = prisma) {
  const live = await liveOffers(bookingId, now, db);
  if (live.length) return live.some((offer) => offer.driverId === driverId);
  const previous = await db.dispatchOffer.findMany({ where: { bookingId }, select: { id: true }, take: 1 });
  return previous.length === 0;
}

/** Drivers eligible for this booking at this wave's radius. */
 async function offerCandidates(booking: {
  id: string;
  type: string;
  pickup: unknown;
  dropoff: unknown;
  aiAgentLog: unknown;
  dispatchOpenedAt: Date | null;
}, wave: number, config = pilotConfig()) {
  const point = booking.pickup as { lat?: number; lng?: number } | null;
  if (typeof point?.lat !== "number" || typeof point.lng !== "number") return [];
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return [];

  const meta = booking.aiAgentLog as { productId?: string; testMode?: boolean } | null;
  const transport = booking.type === "RIDE" || booking.type === "DELIVERY";
  if (transport && (!withinTransportServiceArea(booking.pickup, meta?.testMode === true) || !withinTransportServiceArea(booking.dropoff, meta?.testMode === true))) return [];
  const radius = waveRadiusKm(wave, config);
  const freshSince = new Date(Date.now() - config.locationFreshnessSeconds * 1000);
  // A wider wave must reach people who have not already declined or let this
  // dispatch attempt lapse. Otherwise the same nearest cap gets every wave,
  // even when somebody further away is willing to take the job. A release
  // starts a new dispatch window, so an old refusal does not last forever.
  const answered = await prisma.dispatchOffer.findMany({
    where: {
      bookingId: booking.id,
      ...(booking.dispatchOpenedAt ? { offeredAt: { gte: booking.dispatchOpenedAt } } : {}),
      OR: [{ status: { in: ["REJECTED", "EXPIRED"] } }, { status: "OFFERED", expiresAt: { lte: new Date() } }],
    },
    select: { driverId: true },
  });
  const excluded = new Set(answered.map((offer) => offer.driverId));

  const drivers = await prisma.driver.findMany({
    where: {
      approvalStatus: "APPROVED",
      status: "ONLINE",
      locationUpdatedAt: { gte: freshSince },
      bookings: { none: { status: { in: ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] } } },
      ...(booking.type === "RIDE" ? { rideProduct: meta?.productId || "go" } : {}),
    },
    select: {
      id: true, userId: true, currentLat: true, currentLng: true,
      locationUpdatedAt: true, locationAccuracy: true,
      user: { select: { documents: { select: expiryDocumentSelect } } },
    },
  });

  const pickup = { lat: point.lat, lng: point.lng };
  return drivers
    .filter((d) => evaluateDriverDocumentExpiry(d.user.documents).canReceiveNewJobs && !excluded.has(d.id) && freshLocation(d, Date.now(), config) && nearPickup(d, pickup, radius, config) && (!transport || withinTransportServiceArea({ lat: d.currentLat, lng: d.currentLng }, meta?.testMode === true)))
    // Nearest first. Deliberately simple and explainable, not a learned ranking.
    .sort((a, b) =>
      haversineKm(pickup, { lat: a.currentLat!, lng: a.currentLng! }) -
      haversineKm(pickup, { lat: b.currentLat!, lng: b.currentLng! }),
    )
    .slice(0, config.offersPerWave)
    .map((driver) => ({
      id: driver.id, userId: driver.userId, currentLat: driver.currentLat, currentLng: driver.currentLng,
      locationUpdatedAt: driver.locationUpdatedAt, locationAccuracy: driver.locationAccuracy,
    }));
}

/**
 * Send the next wave.
 *
 * Returns how many drivers were offered the job. Zero means this wave found
 * nobody, which is a fact the sweep needs, not a failure to hide.
 */
export async function openWave(bookingId: string, config = pilotConfig()) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, type: true, pickup: true, dropoff: true, aiAgentLog: true, status: true,
      paymentStatus: true, dispatchReady: true, driverId: true, fulfillment: true,
      dispatchWave: true, dispatchOpenedAt: true, total: true,
    },
  });
  if (!booking) return { offered: 0, wave: 0, reason: "not found" };
  if (
    booking.status !== "PENDING" || booking.paymentStatus !== "PAID" ||
    !booking.dispatchReady || booking.driverId || booking.fulfillment !== "delivery"
  ) {
    return { offered: 0, wave: booking.dispatchWave, reason: "not dispatchable" };
  }
  if ((await liveOffers(booking.id)).length) {
    return { offered: 0, wave: booking.dispatchWave, reason: "a wave is still live" };
  }

  const wave = booking.dispatchWave + 1;
  const candidates = await offerCandidates(booking, wave, config);
  const openedAt = new Date();
  const expiresAt = new Date(openedAt.getTime() + config.offerTtlSeconds * 1000);
  // The booking row serializes wave creation against claims, cancellation and
  // other sweep workers. Offers and progress must commit together.
  const opened = await prisma.$transaction(async (tx) => {
    const advanced = await tx.booking.updateMany({
      where: {
        id: booking.id, dispatchWave: booking.dispatchWave, dispatchOpenedAt: booking.dispatchOpenedAt,
        status: "PENDING", paymentStatus: "PAID", dispatchReady: true,
        driverId: null, fulfillment: "delivery",
      },
      data: {
        dispatchWave: wave,
        ...(booking.dispatchOpenedAt ? {} : { dispatchOpenedAt: openedAt }),
      },
    });
    if (!advanced.count) return false;
    if (candidates.length) await tx.dispatchOffer.createMany({
      data: candidates.map((driver) => ({
        bookingId: booking.id, driverId: driver.id, wave, expiresAt, offeredAt: openedAt,
      })),
      skipDuplicates: true,
    });
    await createNotifications(candidates.map((d) => d.userId), {
      title: "New job offer",
      body: `${booking.type} · you have ${config.offerTtlSeconds} seconds to accept.`,
      type: "JOB_OFFER",
      data: { bookingId: booking.id, href: "/driver", audience: "GENERAL", expiresAt: expiresAt.toISOString() },
    }, tx);
    await recordBookingEvent({
      bookingId: booking.id, event: "DISPATCH_OPENED", actorType: "SYSTEM",
      metadata: { wave, offered: candidates.length, radiusKm: waveRadiusKm(wave, config), expiresAt: expiresAt.toISOString() },
    }, tx);
    return true;
  });
  if (!opened) return { offered: 0, wave: booking.dispatchWave, reason: "dispatch state changed" };
  if (!candidates.length) return { offered: 0, wave, reason: "no eligible driver in range" };
  scheduleNotificationDelivery();

  return { offered: candidates.length, wave, reason: "offered" };
}

/** Mark lapsed offers, so a failed wave stops looking live. */
export async function expireLapsedOffers(now = new Date()) {
  const result = await prisma.dispatchOffer.updateMany({
    where: { status: "OFFERED", expiresAt: { lte: now } },
    data: { status: "EXPIRED", respondedAt: now },
  });
  return result.count;
}

/**
 * Close out the losing offers once a driver has the job.
 *
 * The winner's offer is accepted; everyone else's is superseded rather than
 * left dangling, so a driver's app can tell them the job is gone.
 */
export async function settleOffersOnClaim(bookingId: string, driverId: string, now = new Date(), db: Pick<Prisma.TransactionClient, "dispatchOffer"> = prisma) {
  await db.dispatchOffer.updateMany({
    where: { bookingId, driverId, status: "OFFERED" },
    data: { status: "ACCEPTED", respondedAt: now },
  });
  const superseded = await db.dispatchOffer.updateMany({
    where: { bookingId, status: "OFFERED", driverId: { not: driverId } },
    data: { status: "SUPERSEDED", respondedAt: now },
  });
  return superseded.count;
}

/** A driver declining is a real answer and is worth keeping. */
export async function rejectOffer(bookingId: string, driverId: string, now = new Date()) {
  const result = await prisma.dispatchOffer.updateMany({
    where: { bookingId, driverId, status: "OFFERED", expiresAt: { gt: now } },
    data: { status: "REJECTED", respondedAt: now },
  });
  if (result.count) {
    await recordBookingEvent({
      bookingId, event: "DRIVER_RELEASED", actorType: "DRIVER", actorId: driverId,
      metadata: { reason: "offer declined" },
    });
  }
  return result.count;
}
