import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";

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
        id: true, userId: true, status: true, pickup:true, dropoff:true,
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
    const drivers = active && driver && coordinatesValid ? [{
      id: driver.id, vehicle: driver.vehicle, status: driver.status,
      currentLat: driver.currentLat, currentLng: driver.currentLng, user: driver.user, locationUpdatedAt:driver.locationUpdatedAt, accuracy:driver.locationAccuracy,
    }] : [];
    let etaMin:number|null=null;
    if(active && driver && coordinatesValid && ageMs!=null && ageMs<90000){try{const {roadRoute,validPlace}=await import("@/lib/transport");const target=booking.status==="ASSIGNED"?booking.pickup:booking.dropoff;if(validPlace(target)){const route=await roadRoute({address:"General location",lat:driver.currentLat!,lng:driver.currentLng!},target);etaMin=Math.ceil(route.durationMin);}}catch{}}
    return NextResponse.json({
      etaMin, drivers, booking: { id: booking.id, status: booking.status }, simulated: false,
      // A location timestamp is required before freshness can be established.
      freshness: !active ? "inactive" : ageMs==null ? "unknown" : ageMs>90000 ? "stale" : "fresh", ageSeconds:ageMs==null?null:Math.floor(ageMs/1000),
    });
  } catch {
    return NextResponse.json({ error: "Tracking unavailable" }, { status: 503 });
  }
}
