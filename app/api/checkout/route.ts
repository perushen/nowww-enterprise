import { resolveIdentity } from "@/lib/auth/identity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/env";
import { getErrorMessage } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import {
  availablePaymentProviders,
  createStripeCheckout,
  markBookingPaid,
  resolveProvider,
} from "@/lib/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/checkout
 * body: { bookingId: string, provider?: "stripe" | "demo" | "auto" }
 *
 * Returns:
 *  - stripe: { mode: "stripe", url }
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
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Each attempt opens a provider session.
    const limited = enforce(req, "checkout", identity.userId, "Too many payment attempts. Wait a moment and try again.");
    if (limited) return limited;
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking || booking.userId !== identity.userId) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED") {
      return NextResponse.json({ error: "Booking is closed" }, { status: 409 });
    }
    if (booking.paymentStatus === "PAID") {
      return NextResponse.json({ error: "Already paid" }, { status: 400 });
    }

    // Reject retired Ozow provider
    if (body.provider?.toLowerCase() === "ozow") {
      return NextResponse.json(
        {
          error: "Ozow is no longer supported. Use stripe or demo.",
          available: availablePaymentProviders(),
        },
        { status: 400 },
      );
    }

    // A proposal merchant is listed so the business can be shown its own
    // storefront. It has not agreed to supply anything, so no card may be
    // charged against it — whatever provider the client asked for. The whole
    // flow still runs: the order reaches the merchant and a driver is offered
    // the job. Only the money stops here.
    const vendor = booking.vendorId
      ? await prisma.vendor.findUnique({ where: { id: booking.vendorId } })
      : null;

    if (vendor?.proposalOnly) {
      const updated = await markBookingPaid({
        bookingId,
        mode: "proposal",
        provider: "proposal",
      });
      return NextResponse.json({
        mode: "proposal",
        provider: "proposal",
        available: [],
        booking: updated,
        notice: `${vendor.businessName} is listed as a proposal. No card has been charged and nothing will be delivered. The order below is a demonstration of the real flow.`,
        url: `${appUrl()}/checkout/success?booking_id=${bookingId}&proposal=1&provider=proposal`,
      });
    }

    const provider = resolveProvider(body.provider);
    const available = availablePaymentProviders();

    if (body.provider && body.provider !== "auto" && body.provider !== "demo") {
      if (!available.includes(body.provider as "stripe")) {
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
