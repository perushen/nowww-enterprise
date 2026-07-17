import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Customer cancel - Customer cancel before completion */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  if (!id) return jsonError("id required", 400);

  try {
    const booking = await prisma.booking.findUnique({ where: { id } });
    if (!booking) return jsonError("Booking not found", 404);

    if (["COMPLETED", "CANCELLED"].includes(booking.status)) {
      return jsonError("Booking already closed", 400);
    }

    // Soft auth: if identity present, must own booking
    const identity = await resolveIdentity(req);
    if (identity && booking.userId !== identity.userId) {
      // allow demo/admin-less cancel for guest track links in MVP
      if (identity.role !== "ADMIN") {
        return jsonError("Not your booking", 403);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.update({
        where: { id },
        data: { status: "CANCELLED" },
      });
      if (booking.driverId) {
        await tx.driver.update({
          where: { id: booking.driverId },
          data: { status: "ONLINE" },
        });
      }
      return b;
    });

    try {
      const { notifyBookingLifecycle } = await import("@/lib/notifications");
      let driverUserId: string | undefined;
      if (booking.driverId) {
        const d = await prisma.driver.findUnique({
          where: { id: booking.driverId },
          select: { userId: true },
        });
        driverUserId = d?.userId;
      }
      await notifyBookingLifecycle({
        userId: booking.userId,
        bookingId: booking.id,
        event: "CANCELLED",
        bookingType: booking.type,
        driverUserId,
      });
    } catch {
      /* non-blocking */
    }

    return jsonOk({ booking: updated });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Cancel failed"), 500);
  }
}
