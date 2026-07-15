import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";
import { publicBookingForDriver } from "@/lib/otp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  const driver = await prisma.driver.findUnique({
    where: { userId: identity.userId },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      bookings: {
        where: {
          status: { in: ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          user: { select: { name: true, phone: true } },
        },
      },
    },
  });

  if (!driver) {
    return NextResponse.json(
      { error: "Complete driver onboarding first", onboarded: false },
      { status: 404 },
    );
  }

  return NextResponse.json({
    driver: {
      ...driver,
      bookings: driver.bookings.map(publicBookingForDriver),
    },
    onboarded: true,
  });
}

export async function PATCH(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  let body: {
    status?: "OFFLINE" | "ONLINE" | "BUSY";
    currentLat?: number;
    currentLng?: number;
    vehicle?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const driver = await prisma.driver.update({
      where: { userId: identity.userId },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(typeof body.currentLat === "number"
          ? { currentLat: body.currentLat }
          : {}),
        ...(typeof body.currentLng === "number"
          ? { currentLng: body.currentLng }
          : {}),
        ...(body.vehicle ? { vehicle: body.vehicle } : {}),
      },
    });
    return NextResponse.json({ driver });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Update failed") },
      { status: 500 },
    );
  }
}
