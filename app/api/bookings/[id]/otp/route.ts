import { prisma } from "@/lib/prisma";
import { otpMatches, generateOtp } from "@/lib/otp";
import { notifyCustomer } from "@/lib/notifications";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/bookings/[id]/otp
 * body: { action: "verify" | "resend", code?: string }
 *
 * - verify: driver/merchant enters customer OTP to complete handover
 * - resend: regenerate OTP and notify customer (demo)
 */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  let body: { action?: string; code?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const action = body.action || "verify";

  try {
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true } },
        driver: { include: { user: { select: { id: true, name: true } } } },
      },
    });
    if (!booking) return jsonError("Booking not found", 404);

    if (action === "resend") {
      const identity = await resolveIdentity(req);
      // Customer or open demo: allow resend for active trips
      if (
        ["COMPLETED", "CANCELLED"].includes(booking.status)
      ) {
        return jsonError("Trip already closed", 400);
      }
      const otpCode = generateOtp(4);
      const updated = await prisma.booking.update({
        where: { id },
        data: { otpCode, otpVerified: false },
      });
      await notifyCustomer({
        userId: booking.userId,
        title: "New handover OTP",
        body: `Your new code is ${otpCode}. Share only when the captain/order is with you.`,
        type: "OTP_RESEND",
        bookingId: booking.id,
      });
      // Only return full OTP to the customer (or demo without identity)
      const reveal =
        !identity ||
        identity.userId === booking.userId ||
        identity.role === "ADMIN";
      return jsonOk({
        ok: true,
        otpCode: reveal ? updated.otpCode : undefined,
        message: "OTP resent to customer",
      });
    }

    if (action === "verify") {
      const code = String(body.code || "").trim();
      if (!code || code.length < 4) {
        return jsonError("Enter the 4-digit OTP from the customer", 400);
      }
      if (booking.otpVerified) {
        return jsonOk({ ok: true, alreadyVerified: true, booking });
      }
      if (!otpMatches(booking.otpCode, code)) {
        return jsonError("Incorrect OTP", 400);
      }

      const updated = await prisma.booking.update({
        where: { id },
        data: { otpVerified: true },
        include: {
          user: { select: { name: true, phone: true } },
          driver: {
            include: { user: { select: { name: true } } },
          },
        },
      });

      await notifyCustomer({
        userId: booking.userId,
        title: "OTP verified",
        body: "Handover code confirmed. Trip can be completed.",
        type: "OTP_VERIFIED",
        bookingId: booking.id,
      });

      return jsonOk({ ok: true, booking: updated, verified: true });
    }

    return jsonError("Unknown action", 400);
  } catch (err) {
    return jsonError(getErrorMessage(err, "OTP action failed"), 500);
  }
}
