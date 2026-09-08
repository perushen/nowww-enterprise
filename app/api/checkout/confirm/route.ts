import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { hasStripe } from "@/lib/env";
import { markBookingPaid, validatePaidSession } from "@/lib/payments";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client-side success page confirmation (also covered by webhooks). */
export async function GET(req: Request) {
  const sessionId = new URL(req.url).searchParams.get("session_id");
  if (!sessionId) {
    return NextResponse.json({ error: "session_id required" }, { status: 400 });
  }

  if (!hasStripe()) {
    return NextResponse.json({ error: "Payment provider unavailable" }, { status: 503 });
  }

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const bookingId = session.metadata?.bookingId;
    const booking = bookingId ? await prisma.booking.findUnique({ where: { id: bookingId } }) : null;
    if (!booking || booking.userId !== identity.userId) return NextResponse.json({ error: "Booking not found" }, { status: 404 });

    if (
      session.payment_status === "paid" &&
      bookingId
    ) {
      await validatePaidSession(session, bookingId);
      const pi =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;

      await markBookingPaid({
        bookingId,
        stripeSessionId: session.id,
        stripePaymentIntentId: pi,
        mode: "stripe",
      });
    }

    return NextResponse.json({
      ok: true,
      bookingId,
      paymentStatus: session.payment_status,
      sessionStatus: session.status,
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Confirm failed") },
      { status: 502 },
    );
  }
}
