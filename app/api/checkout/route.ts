import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/env";
import { getErrorMessage } from "@/lib/api";
import {
  availablePaymentProviders,
  createOzowCheckout,
  createStripeCheckout,
  markBookingPaid,
  resolveProvider,
} from "@/lib/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/checkout
 * body: { bookingId: string, provider?: "stripe" | "ozow" | "demo" | "auto" }
 *
 * Returns:
 *  - stripe: { mode: "stripe", url }
 *  - ozow:   { mode: "ozow", form: { action, method, fields } }
 *  - demo:   { mode: "demo", url }
 */
export async function POST(req: Request) {
  let body: { bookingId?: string; provider?: string };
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

    const provider = resolveProvider(body.provider);
    const available = availablePaymentProviders();

    if (body.provider && body.provider !== "auto" && body.provider !== "demo") {
      if (!available.includes(body.provider as "stripe" | "ozow")) {
        return NextResponse.json(
          {
            error: `${body.provider} is not configured`,
            available,
          },
          { status: 400 },
        );
      }
    }

    if (provider === "demo") {
      const updated = await markBookingPaid({
        bookingId,
        mode: "demo",
        provider: "demo",
      });
      return NextResponse.json({
        mode: "demo",
        provider: "demo",
        available,
        booking: updated,
        url: `${appUrl()}/checkout/success?booking_id=${bookingId}&demo=1&provider=demo`,
      });
    }

    if (provider === "stripe") {
      const { session, reused } = await createStripeCheckout(bookingId);
      if (!session.url) {
        return NextResponse.json(
          { error: "Stripe did not return a checkout URL" },
          { status: 502 },
        );
      }
      return NextResponse.json({
        mode: "stripe",
        provider: "stripe",
        reused,
        available,
        url: session.url,
        sessionId: session.id,
      });
    }

    // ozow
    const { form, reference } = await createOzowCheckout(bookingId);
    return NextResponse.json({
      mode: "ozow",
      provider: "ozow",
      available,
      reference,
      form,
      // convenience for clients that can only redirect with GET form page
      redirectPage: `${appUrl()}/checkout/ozow?bookingId=${bookingId}&ref=${encodeURIComponent(reference)}`,
    });
  } catch (err) {
    const message = getErrorMessage(err, "Checkout failed");
    console.error("[api/checkout]", message);
    const status =
      message === "Booking not found"
        ? 404
        : message === "Already paid"
          ? 400
          : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET() {
  return NextResponse.json({
    available: availablePaymentProviders(),
  });
}
