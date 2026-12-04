import { freshLocation } from "@/lib/dispatch";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { cachedEta, etaCacheKey } from "@/lib/route-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Tracking is limited to an authorized active booking, using stored telemetry only. */
export async function GET(req: Request) {
  try {
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const bookingId = new URL(req.url).searchParams.get("bookingId");
    if (!bookingId) return NextResponse.json({ drivers: [], booking: null, simulated: false });
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true, userId: true, status: true, pickup:true, dropoff:true, type:true, aiAgentLog:true,
        driver: { select: {
          id: true, userId: true, vehicle: true, status: true, currentLat: true, currentLng: true, locationUpdatedAt:true, locationAccuracy:true,
          user: { select: { name: true } },
        } },
      },
    });
    if (!booking || (booking.userId !== identity.userId && identity.role !== "ADMIN" &&
      !(identity.role === "DRIVER" && booking.driver?.userId === identity.userId))) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    const driver = booking.driver;
    const active = ["ASSIGNED", "IN_PROGRESS", "ARRIVED"].includes(booking.status);
    const coordinatesValid = driver?.currentLat != null && driver.currentLng != null &&
      Number.isFinite(driver.currentLat) && Number.isFinite(driver.currentLng) &&
      Math.abs(driver.currentLat) <= 90 && Math.abs(driver.currentLng) <= 180;
    const ageMs = driver?.locationUpdatedAt ? Date.now()-driver.locationUpdatedAt.getTime() : null;
    const usableFix = driver && freshLocation(driver);
    const log = booking.aiAgentLog;
    const simulated = log != null && typeof log === "object" && !Array.isArray(log) && log.testMode === true;
    const drivers = active && driver && coordinatesValid ? [{
      id: driver.id, vehicle: driver.vehicle, status: driver.status,
      currentLat: driver.currentLat, currentLng: driver.currentLng, user: driver.user, locationUpdatedAt:driver.locationUpdatedAt, accuracy:driver.locationAccuracy,
    }] : [];
    // Routing is billed per call and tracking is polled, so the ETA is cached
    // per booking, stage and quantised driver position. A routing failure
    // degrades to the last known answer instead of fabricating movement.
    let etaMin: number | null = null;
    let etaFresh: boolean | null = null;
    let etaAgeSeconds: number | null = null;
    if (active && driver && coordinatesValid && usableFix) {
      const { roadRoute, validPlace } = await import("@/lib/transport");
      const target = booking.status === "ASSIGNED" ? booking.pickup : booking.dropoff;
      if (validPlace(target)) {
        const from = { address: "General location", lat: driver.currentLat!, lng: driver.currentLng! };
        const cached = await cachedEta(
          etaCacheKey({ bookingId: booking.id, stage: booking.status, lat: from.lat, lng: from.lng }),
          async () => Math.ceil((await roadRoute(from, target, booking.type==="RIDE"?"RIDE":undefined)).durationMin),
        );
        if (cached) {
          etaMin = cached.etaMin;
          etaFresh = cached.fresh;
          etaAgeSeconds = cached.ageSeconds;
        }
      }
    }
    return NextResponse.json({
      etaMin, etaFresh, etaAgeSeconds, drivers, booking: { id: booking.id, status: booking.status }, simulated,
      // A location timestamp is required before freshness can be established.
      freshness: !active ? "inactive" : ageMs==null || ageMs<0 ? "unknown" : usableFix ? "fresh" : "stale", ageSeconds:ageMs==null?null:Math.floor(ageMs/1000),
    });
  } catch {
    return NextResponse.json({ error: "Tracking unavailable" }, { status: 503 });
  }
}
