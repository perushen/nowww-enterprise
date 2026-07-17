import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";
import { otpMatches, publicBookingForDriver } from "@/lib/otp";
import { notifyBookingLifecycle } from "@/lib/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Marketplace job types Generals can claim (multi-vertical) */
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
      // Paid first, then newest — Generals prioritize confirmed revenue
      orderBy: [{ paymentStatus: "desc" }, { createdAt: "desc" }],
      take: 40,
      include: {
        user: { select: { name: true, phone: true } },
      },
    });
    // Stable paid-first sort (Prisma enum order is not guaranteed PAID-first)
    const ranked = [...jobs].sort((a, b) => {
      const score = (p: string | null | undefined) =>
        p === "PAID" ? 0 : p === "PENDING" ? 1 : 2;
      const d = score(a.paymentStatus) - score(b.paymentStatus);
      if (d !== 0) return d;
      return (
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    });
    return NextResponse.json({
      jobs: ranked.map(publicBookingForDriver),
    });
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
 * - arrive: { action: "arrive", bookingId } → ARRIVED (outside — customer shares OTP)
 * - complete: { action: "complete", bookingId, otp? } → COMPLETED (OTP required if set)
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
    action?: "accept" | "start" | "arrive" | "complete" | "cancel";
    otp?: string;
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
      include: { user: { select: { name: true } } },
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

    const driverName = driver.user?.name || "General";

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

      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "ASSIGNED",
        driverName,
        bookingType: booking.type,
        driverUserId: identity.userId,
      });

      return NextResponse.json({
        booking: publicBookingForDriver(updatedBooking),
        driver: updatedDriver,
        action: "accept",
      });
    }

    // start / arrive / complete / cancel require ownership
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

      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "IN_PROGRESS",
        driverName,
        bookingType: booking.type,
      });

      return NextResponse.json({
        booking: publicBookingForDriver(updated),
        action: "start",
      });
    }

    if (action === "arrive") {
      if (!["ASSIGNED", "IN_PROGRESS", "ARRIVED"].includes(booking.status)) {
        return NextResponse.json(
          { error: "Cannot mark arrived for this trip" },
          { status: 400 },
        );
      }
      const updated = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: "ARRIVED" },
        include: { user: { select: { name: true, phone: true } } },
      });

      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "ARRIVED",
        driverName,
        otpCode: booking.otpCode,
        bookingType: booking.type,
      });

      return NextResponse.json({
        booking: publicBookingForDriver(updated),
        action: "arrive",
        message: "Customer notified — ask for OTP to complete",
      });
    }

    if (action === "complete") {
      if (
        !["ASSIGNED", "IN_PROGRESS", "ARRIVED"].includes(booking.status)
      ) {
        return NextResponse.json(
          { error: "Cannot complete this trip" },
          { status: 400 },
        );
      }

      // OTP required when code exists and not yet verified
      if (booking.otpCode && !booking.otpVerified) {
        const code = String(body.otp || "").trim();
        if (!code) {
          return NextResponse.json(
            {
              error: "Customer OTP required to complete",
              requiresOtp: true,
            },
            { status: 400 },
          );
        }
        if (!otpMatches(booking.otpCode, code)) {
          return NextResponse.json(
            { error: "Incorrect OTP", requiresOtp: true },
            { status: 400 },
          );
        }
      }

      const [updatedBooking, updatedDriver] = await prisma.$transaction([
        prisma.booking.update({
          where: { id: booking.id },
          data: {
            status: "COMPLETED",
            otpVerified: true,
          },
          include: { user: { select: { name: true, phone: true } } },
        }),
        prisma.driver.update({
          where: { id: driver.id },
          data: { status: "ONLINE" },
        }),
      ]);

      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "COMPLETED",
        driverName,
        bookingType: booking.type,
        driverUserId: identity.userId,
      });

      return NextResponse.json({
        booking: publicBookingForDriver(updatedBooking),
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

      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "CANCELLED",
        bookingType: booking.type,
        driverUserId: identity.userId,
      });

      return NextResponse.json({
        booking: publicBookingForDriver(updatedBooking),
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
