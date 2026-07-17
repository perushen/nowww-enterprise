import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";
import { notifyMerchantAccepted } from "@/lib/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Merchant accepts / starts preparing an order.
 * POST { bookingId }
 */
export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["VENDOR"])) {
    return NextResponse.json({ error: "Merchants only" }, { status: 403 });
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
    const vendor = await prisma.vendor.findUnique({
      where: { userId: identity.userId },
    });
    if (!vendor) {
      return NextResponse.json(
        { error: "Complete merchant onboarding first" },
        { status: 404 },
      );
    }

    const booking = await prisma.booking.findUnique({
      where: { id: body.bookingId },
    });
    if (!booking) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (
      vendor.services.length &&
      !vendor.services.includes(booking.type as never)
    ) {
      return NextResponse.json(
        { error: "Order vertical does not match your store" },
        { status: 403 },
      );
    }

    // Mark in progress if still pending
    const updated =
      booking.status === "PENDING"
        ? await prisma.booking.update({
            where: { id: booking.id },
            data: { status: "IN_PROGRESS" },
          })
        : booking;

    await notifyMerchantAccepted({
      customerUserId: booking.userId,
      bookingId: booking.id,
      businessName: vendor.businessName,
    });

    return NextResponse.json({
      ok: true,
      booking: updated,
      message: "Customer notified - store preparing",
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Could not acknowledge order") },
      { status: 500 },
    );
  }
}
