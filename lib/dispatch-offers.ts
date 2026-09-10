import { prisma } from "@/lib/prisma";
import { freshLocation, nearPickup } from "@/lib/dispatch";
import { haversineKm } from "@/lib/ride/geo";
import { pilotConfig, waveRadiusKm } from "@/lib/pilot-config";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotifications } from "@/lib/notifications";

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
export async function liveOffers(bookingId: string, now = new Date()) {
  return prisma.dispatchOffer.findMany({
    where: { bookingId, status: "OFFERED", expiresAt: { gt: now } },
    select: { id: true, driverId: true, wave: true, expiresAt: true },
  });
}

/**
 * Whether this driver may claim this booking.
 *
 * While a wave is live the job belongs to the drivers who were offered it. Once
 * every offer has lapsed the job is open again, which is what makes a failed
 * wave recoverable rather than a dead end.
 */
export async function mayClaim(bookingId: string, driverId: string, now = new Date()) {
  const live = await liveOffers(bookingId, now);
  if (!live.length) return true;
  return live.some((offer) => offer.driverId === driverId);
}

/** Drivers eligible for this booking at this wave's radius. */
export async function offerCandidates(booking: {
  id: string;
  type: string;
  pickup: unknown;
  aiAgentLog: unknown;
}, wave: number, config = pilotConfig()) {
  const point = booking.pickup as { lat?: number; lng?: number } | null;
  if (typeof point?.lat !== "number" || typeof point.lng !== "number") return [];
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return [];

  const meta = booking.aiAgentLog as { productId?: string } | null;
  const radius = waveRadiusKm(wave, config);
  const freshSince = new Date(Date.now() - config.locationFreshnessSeconds * 1000);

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
    },
  });

  const pickup = { lat: point.lat, lng: point.lng };
  return drivers
    .filter((d) => freshLocation(d) && nearPickup(d, pickup, radius))
    // Nearest first. Deliberately simple and explainable, not a learned ranking.
    .sort((a, b) =>
      haversineKm(pickup, { lat: a.currentLat!, lng: a.currentLng! }) -
      haversineKm(pickup, { lat: b.currentLat!, lng: b.currentLng! }),
    )
    .slice(0, config.offersPerWave);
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
      id: true, type: true, pickup: true, aiAgentLog: true, status: true,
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
  if (!candidates.length) {
    // Still record the attempt, otherwise the widening never progresses.
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        dispatchWave: wave,
        ...(booking.dispatchOpenedAt ? {} : { dispatchOpenedAt: new Date() }),
      },
    });
    return { offered: 0, wave, reason: "no eligible driver in range" };
  }

  const expiresAt = new Date(Date.now() + config.offerTtlSeconds * 1000);
  await prisma.dispatchOffer.createMany({
    data: candidates.map((driver) => ({
      bookingId: booking.id, driverId: driver.id, wave, expiresAt,
    })),
    skipDuplicates: true,
  });
  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      dispatchWave: wave,
      ...(booking.dispatchOpenedAt ? {} : { dispatchOpenedAt: new Date() }),
    },
  });

  await createNotifications(candidates.map((d) => d.userId), {
    title: "New job offer",
    body: `${booking.type} · you have ${config.offerTtlSeconds} seconds to accept.`,
    type: "JOB_OFFER",
    data: { bookingId: booking.id, href: "/driver", audience: "GENERAL", expiresAt: expiresAt.toISOString() },
  });

  await recordBookingEvent({
    bookingId: booking.id,
    event: "DISPATCH_OPENED",
    actorType: "SYSTEM",
    metadata: {
      wave, offered: candidates.length,
      radiusKm: waveRadiusKm(wave, config),
      expiresAt: expiresAt.toISOString(),
    },
  });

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
export async function settleOffersOnClaim(bookingId: string, driverId: string, now = new Date()) {
  await prisma.dispatchOffer.updateMany({
    where: { bookingId, driverId, status: "OFFERED" },
    data: { status: "ACCEPTED", respondedAt: now },
  });
  const superseded = await prisma.dispatchOffer.updateMany({
    where: { bookingId, status: "OFFERED", driverId: { not: driverId } },
    data: { status: "SUPERSEDED", respondedAt: now },
  });
  return superseded.count;
}

/** A driver declining is a real answer and is worth keeping. */
export async function rejectOffer(bookingId: string, driverId: string, now = new Date()) {
  const result = await prisma.dispatchOffer.updateMany({
    where: { bookingId, driverId, status: "OFFERED" },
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
