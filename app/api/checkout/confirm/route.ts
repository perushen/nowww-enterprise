import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { hasStripe } from "@/lib/env";
import {
  markBookingPaid,
  PaymentMismatchError,
  recordClientConfirmation,
  validatePaidSession,
} from "@/lib/payments";
import { getErrorMessage } from "@/lib/api";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client-side success page confirmation (also covered by webhooks). */
const _get = async (req: Request) => {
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

    let bookingStatus = booking.status;
    if (
      session.payment_status === "paid" &&
      bookingId
    ) {
      const pi =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;
      const receipt = {
        sessionId: session.id,
        bookingId,
        paymentIntentId: pi,
        amountCents: session.amount_total,
        currency: session.currency,
      };

      try {
        await validatePaidSession(session, bookingId);
      } catch (err) {
        // The provider says paid but the session does not match the order. Record
        // it for an operator instead of settling on mismatched facts. An
        // infrastructure failure is not recorded as a decision.
        if (err instanceof PaymentMismatchError) {
          await recordClientConfirmation({ ...receipt, status: "NEEDS_REVIEW", detail: err.message });
        }
        throw err;
      }

      const settled = await markBookingPaid({
        bookingId,
        stripeSessionId: session.id,
        stripePaymentIntentId: pi,
        mode: "stripe",
      });
      bookingStatus = settled?.status ?? bookingStatus;
      // Settlement outside the webhook is still a settlement worth recording.
      await recordClientConfirmation({ ...receipt, status: "PROCESSED" });
    }

    return NextResponse.json({
      ok: true,
      bookingId,
      bookingStatus,
      paymentStatus: session.payment_status,
      sessionStatus: session.status,
      testMode: !session.livemode,
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err, "Confirm failed") },
      { status: 502 },
    );
  }
}

export const GET = observed("/api/checkout/confirm", _get);
