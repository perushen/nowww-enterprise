import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Open jobs drivers can claim (pending rides/deliveries without a driver). */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  try {
    const jobs = await prisma.booking.findMany({
      where: {
        driverId: null,
        status: { in: ["PENDING", "ASSIGNED"] },
        type: { in: ["RIDE", "DELIVERY", "GROCERY"] },
        paymentStatus: { in: ["PAID", "UNPAID", "PENDING"] },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        user: { select: { name: true, phone: true } },
      },
    });
    return NextResponse.json({ jobs });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}

/** Accept a job */
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  let body: { bookingId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.bookingId) {
    return NextResponse.json({ error: "bookingId required" }, { status: 400 });
  }

  try {
    const driver = await prisma.driver.findUnique({
      where: { userId: identity.userId },
    });
    if (!driver) {
      return NextResponse.json(
        { error: "Driver profile missing" },
        { status: 400 },
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: body.bookingId },
    });
    if (!booking || booking.driverId) {
      return NextResponse.json(
        { error: "Job unavailable" },
        { status: 409 },
      );
    }

    const updated = await prisma.$transaction([
      prisma.booking.update({
        where: { id: booking.id },
        data: {
          driverId: driver.id,
          status: "ASSIGNED",
        },
      }),
      prisma.driver.update({
        where: { id: driver.id },
        data: { status: "BUSY" },
      }),
    ]);

    return NextResponse.json({ booking: updated[0], driver: updated[1] });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Accept failed") },
      { status: 500 },
    );
  }
}
