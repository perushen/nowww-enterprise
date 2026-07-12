import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

/** Live driver positions for map tracking (DB + simulated motion) */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const bookingId = searchParams.get("bookingId");

  try {
    let drivers = await prisma.driver.findMany({
      where: { status: { in: ["ONLINE", "BUSY"] } },
      take: 20,
      include: {
        user: { select: { name: true } },
      },
    });

    // Seed demo positions if none
    if (drivers.length === 0) {
      const t = Date.now() / 1000;
      return NextResponse.json({
        drivers: [
          {
            id: "sim_1",
            vehicle: "Toyota Corolla · ND 482",
            status: "ONLINE",
            currentLat: -29.725 + Math.sin(t / 40) * 0.01,
            currentLng: 31.065 + Math.cos(t / 35) * 0.012,
            user: { name: "Sipho D." },
          },
          {
            id: "sim_2",
            vehicle: "VW Polo · CA 991",
            status: "BUSY",
            currentLat: -29.74 + Math.cos(t / 50) * 0.008,
            currentLng: 31.05 + Math.sin(t / 45) * 0.01,
            user: { name: "Aisha K." },
          },
        ],
        booking: null,
        simulated: true,
      });
    }

    // Nudge coords slightly so the map feels live
    const t = Date.now() / 60000;
    drivers = drivers.map((d, i) => ({
      ...d,
      currentLat:
        (d.currentLat ?? -29.73) + Math.sin(t + i) * 0.0008,
      currentLng:
        (d.currentLng ?? 31.06) + Math.cos(t + i * 1.3) * 0.0008,
    }));

    let booking = null;
    if (bookingId) {
      booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: {
          driver: {
            include: { user: { select: { name: true } } },
          },
        },
      });
    }

    return NextResponse.json({ drivers, booking, simulated: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed";
    // Fallback simulation when DB down
    const t = Date.now() / 1000;
    return NextResponse.json({
      drivers: [
        {
          id: "sim_fallback",
          vehicle: "Simulated driver",
          status: "ONLINE",
          currentLat: -29.73 + Math.sin(t / 30) * 0.012,
          currentLng: 31.06 + Math.cos(t / 28) * 0.012,
          user: { name: "Demo Driver" },
        },
      ],
      booking: null,
      simulated: true,
      warning: message,
    });
  }
}
