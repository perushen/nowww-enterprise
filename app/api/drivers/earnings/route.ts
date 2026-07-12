import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Captain earnings - completed jobs + today/week totals (Uber/Careem style) */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  try {
    const driver = await prisma.driver.findUnique({
      where: { userId: identity.userId },
    });
    if (!driver) {
      return NextResponse.json({ error: "Not onboarded" }, { status: 404 });
    }

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startOfWeek = new Date();
    startOfWeek.setDate(startOfWeek.getDate() - 7);

    const [todayAgg, weekAgg, allAgg, recent] = await Promise.all([
      prisma.booking.aggregate({
        where: {
          driverId: driver.id,
          status: "COMPLETED",
          createdAt: { gte: startOfDay },
        },
        _sum: { total: true },
        _count: true,
      }),
      prisma.booking.aggregate({
        where: {
          driverId: driver.id,
          status: "COMPLETED",
          createdAt: { gte: startOfWeek },
        },
        _sum: { total: true },
        _count: true,
      }),
      prisma.booking.aggregate({
        where: { driverId: driver.id, status: "COMPLETED" },
        _sum: { total: true },
        _count: true,
      }),
      prisma.booking.findMany({
        where: { driverId: driver.id, status: "COMPLETED" },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          type: true,
          total: true,
          paymentStatus: true,
          createdAt: true,
          pickup: true,
          dropoff: true,
        },
      }),
    ]);

    // Platform take simulation (captain keeps ~80% - transparent like Uber breakdown)
    const grossToday = todayAgg._sum.total ?? 0;
    const grossWeek = weekAgg._sum.total ?? 0;
    const grossAll = allAgg._sum.total ?? 0;
    const keepRate = 0.8;

    return NextResponse.json({
      earnings: {
        today: {
          trips: todayAgg._count,
          gross: grossToday,
          net: Math.round(grossToday * keepRate * 100) / 100,
        },
        week: {
          trips: weekAgg._count,
          gross: grossWeek,
          net: Math.round(grossWeek * keepRate * 100) / 100,
        },
        allTime: {
          trips: allAgg._count,
          gross: grossAll,
          net: Math.round(grossAll * keepRate * 100) / 100,
        },
        keepRate,
        currency: "ZAR",
      },
      recent,
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
