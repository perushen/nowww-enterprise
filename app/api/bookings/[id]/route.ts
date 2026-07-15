import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { publicBookingForDriver } from "@/lib/otp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  try {
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: { select: { name: true, email: true, phone: true } },
        driver: {
          include: { user: { select: { name: true } } },
        },
      },
    });
    if (!booking) return jsonError("Booking not found", 404);

    // Reveal OTP only to the booking customer (or open demo / admin).
    // Captains must collect the code verbally at handover.
    const identity = await resolveIdentity(req);
    const canSeeOtp =
      !identity ||
      identity.userId === booking.userId ||
      identity.role === "ADMIN";

    return jsonOk({
      booking: canSeeOtp ? booking : publicBookingForDriver(booking),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err), 500);
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  let body: { status?: string; paymentStatus?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const allowedStatus = [
    "PENDING",
    "ASSIGNED",
    "IN_PROGRESS",
    "ARRIVED",
    "COMPLETED",
    "CANCELLED",
  ] as const;

  try {
    const booking = await prisma.booking.update({
      where: { id },
      data: {
        ...(body.status &&
        allowedStatus.includes(body.status as (typeof allowedStatus)[number])
          ? {
              status: body.status as (typeof allowedStatus)[number],
            }
          : {}),
        ...(body.paymentStatus
          ? {
              paymentStatus: body.paymentStatus as
                | "UNPAID"
                | "PENDING"
                | "PAID"
                | "FAILED"
                | "REFUNDED",
            }
          : {}),
      },
    });
    return jsonOk({ booking });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Update failed"), 500);
  }
}
