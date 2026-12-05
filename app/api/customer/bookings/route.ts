import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Customer's own bookings only */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["USER", "VENDOR", "DRIVER"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    // Named fields, not every column. This list used to send each order whole:
    // the delivery handover code, the store's pickup code (the General's, never
    // the customer's), the payment provider's references, and the phone number
    // of every General who ever delivered to them. Codes are read one order at
    // a time from /api/bookings/[id]; a list carries none.
    const bookings = await prisma.booking.findMany({
      where: { userId: identity.userId },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true, type: true, status: true, total: true, totalCents: true, currency: true,
        paymentStatus: true, fulfillment: true, merchantStatus: true, vendorId: true,
        pickup: true, dropoff: true, createdAt: true, lifecycleUpdatedAt: true,
        driver: {
          select: {
            vehicle: true,
            user: { select: { name: true } },
          },
        },
      },
    });
    return NextResponse.json({ bookings });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
