import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Marketplace job types captains can claim (Careem/Uber multi-vertical) */
const CLAIMABLE_TYPES = [
  "RIDE",
  "DELIVERY",
  "GROCERY",
  "LIQUOR",
  "CANNABIS",
  "FASHION",
  "BEAUTY",
  "PHARMACY",
] as const;

/** Open jobs drivers can claim */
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
        status: { in: ["PENDING"] },
        type: { in: [...CLAIMABLE_TYPES] },
        paymentStatus: { in: ["PAID", "UNPAID", "PENDING"] },
      },
      orderBy: { createdAt: "desc" },
      take: 40,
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

/**
 * POST actions:
 * - accept: { action: "accept", bookingId }
 * - start: { action: "start", bookingId } → IN_PROGRESS
 * - complete: { action: "complete", bookingId } → COMPLETED, driver ONLINE
 * - cancel: { action: "cancel", bookingId } → CANCELLED, driver ONLINE
 */
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["DRIVER"])) {
    return NextResponse.json({ error: "Drivers only" }, { status: 403 });
  }

  let body: {
    bookingId?: string;
    action?: "accept" | "start" | "complete" | "cancel";
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const action = body.action || "accept";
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
    if (!booking) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    if (action === "accept") {
      if (booking.driverId || booking.status !== "PENDING") {
        return NextResponse.json({ error: "Job unavailable" }, { status: 409 });
      }
      if (driver.status === "OFFLINE") {
        return NextResponse.json(
          { error: "Go online before accepting jobs" },
          { status: 400 },
        );
      }

      const [updatedBooking, updatedDriver] = await prisma.$transaction([
        prisma.booking.update({
          where: { id: booking.id },
          data: { driverId: driver.id, status: "ASSIGNED" },
          include: {
            user: { select: { name: true, phone: true } },
          },
        }),
        prisma.driver.update({
          where: { id: driver.id },
          data: { status: "BUSY" },
        }),
      ]);

      return NextResponse.json({
        booking: updatedBooking,
        driver: updatedDriver,
        action: "accept",
      });
    }

    // start / complete / cancel require ownership
    if (booking.driverId !== driver.id) {
      return NextResponse.json(
        { error: "Not your assignment" },
        { status: 403 },
      );
    }

    if (action === "start") {
      if (!["ASSIGNED", "IN_PROGRESS"].includes(booking.status)) {
        return NextResponse.json(
          { error: "Cannot start this trip" },
          { status: 400 },
        );
      }
      const updated = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: "IN_PROGRESS" },
        include: { user: { select: { name: true, phone: true } } },
      });
      return NextResponse.json({ booking: updated, action: "start" });
    }

    if (action === "complete") {
      if (!["ASSIGNED", "IN_PROGRESS"].includes(booking.status)) {
        return NextResponse.json(
          { error: "Cannot complete this trip" },
          { status: 400 },
        );
      }
      const [updatedBooking, updatedDriver] = await prisma.$transaction([
        prisma.booking.update({
          where: { id: booking.id },
          data: { status: "COMPLETED" },
          include: { user: { select: { name: true, phone: true } } },
        }),
        prisma.driver.update({
          where: { id: driver.id },
          data: { status: "ONLINE" },
        }),
      ]);
      return NextResponse.json({
        booking: updatedBooking,
        driver: updatedDriver,
        action: "complete",
        earnings: updatedBooking.total,
      });
    }

    if (action === "cancel") {
      if (["COMPLETED", "CANCELLED"].includes(booking.status)) {
        return NextResponse.json(
          { error: "Already closed" },
          { status: 400 },
        );
      }
      const [updatedBooking, updatedDriver] = await prisma.$transaction([
        prisma.booking.update({
          where: { id: booking.id },
          data: { status: "CANCELLED", driverId: null },
        }),
        prisma.driver.update({
          where: { id: driver.id },
          data: { status: "ONLINE" },
        }),
      ]);
      return NextResponse.json({
        booking: updatedBooking,
        driver: updatedDriver,
        action: "cancel",
      });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Job action failed") },
      { status: 500 },
    );
  }
}
