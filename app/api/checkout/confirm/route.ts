import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { hasStripe } from "@/lib/env";
import { markBookingPaid } from "@/lib/payments";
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
    return NextResponse.json({ ok: true, mode: "demo" });
  }

  try {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const bookingId = session.metadata?.bookingId;

    if (
      (session.payment_status === "paid" || session.status === "complete") &&
      bookingId
    ) {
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
