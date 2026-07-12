import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl, hasStripe } from "@/lib/env";
import { createCheckoutSession, markBookingPaid } from "@/lib/payments";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { bookingId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const bookingId = body.bookingId?.trim();
  if (!bookingId) {
    return NextResponse.json({ error: "bookingId required" }, { status: 400 });
  }

  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (booking.paymentStatus === "PAID") {
      return NextResponse.json({ error: "Already paid" }, { status: 400 });
    }

    // Demo mode without Stripe keys
    if (!hasStripe()) {
      const updated = await markBookingPaid({
        bookingId,
        mode: "demo",
      });
      return NextResponse.json({
        mode: "demo",
        booking: updated,
        url: `${appUrl()}/checkout/success?booking_id=${bookingId}&demo=1`,
      });
    }

    const { session, reused } = await createCheckoutSession(bookingId);
    if (!session.url) {
      return NextResponse.json(
        { error: "Stripe did not return a checkout URL" },
        { status: 502 },
      );
    }

    return NextResponse.json({
      mode: "stripe",
      reused,
      url: session.url,
      sessionId: session.id,
    });
  } catch (err) {
    const message = getErrorMessage(err, "Checkout failed");
    console.error("[api/checkout]", message);
    const status = message === "Booking not found" ? 404 : message === "Already paid" ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
