import { resolveIdentity } from "@/lib/auth/identity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl, paymentMode, paymentProvider } from "@/lib/env";
import { authenticatedCashScope } from "@/lib/auth/cash-session";
import { LIVE_CASH_PROVIDER } from "@/lib/cash-live/policy";
import { CASH_REHEARSAL_PROVIDER, loopbackCashRequest } from "@/lib/cash-rehearsal";
import { getErrorMessage } from "@/lib/api";
import { isCashCustomer } from "@/lib/cash-live/customer-http";
import { CASH_INTAKE_WIRED, cashIntakeAllowed } from "@/lib/cash-live/release";

import { enforceShared } from "@/lib/rate-limit-store";
import {
  availablePaymentProviders,
  createStripeCheckout,
  markBookingPaid,
  resolveProvider,
} from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { ValidationError, only, readJsonObject, requireId } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/checkout
 * body: { bookingId: string, provider?: "stripe" | "paystack" | "demo" | "auto" }
 *
 * Returns:
 *  - stripe: { mode: "stripe", url }
 *  - demo:   { mode: "demo", url }
 */
const _post = async (req: Request) => {
  let body: Record<string, unknown>;
  let bookingId: string;
  try {
    body = await readJsonObject(req);
    // Refused rather than ignored: a field this route does not read is a field
    // the caller believes in, and silence about it is how a client thinks it
    // set something it did not.
    only(body, ["bookingId", "provider"]);
    bookingId = requireId(body, "bookingId", "bookingId");
  } catch (err) {
    if (err instanceof ValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  if (body.provider !== undefined && typeof body.provider !== "string") {
    return NextResponse.json({ error: "Invalid payment provider" }, { status: 400 });
  }
  // Provider is validated here rather than by the helper so that the reply can
  // keep telling the caller which providers are actually available.
  const requestedProvider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "auto";
  if (!["auto", "stripe", "paystack", "demo"].includes(requestedProvider)) {
    return NextResponse.json({ error: "Unsupported payment provider", available: availablePaymentProviders() }, { status: 400 });
  }

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Each attempt opens a provider session.
    const limited = await enforceShared(req, "checkout", identity.userId, "Too many payment attempts. Wait a moment and try again.");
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

    // A proposal merchant is listed so the business can be shown its own
    // storefront. It has not agreed to supply anything, so no card may be
    // charged against it and no order may run against it. This used to settle
    // a "demonstration": the booking was marked paid with no money taken, the
    // store was told a customer had paid and real Generals were offered the
    // job. During a live pilot that sends a driver to collect an order nobody
    // made, so it is refused, as every screen already says.
    const vendor = booking.vendorId
      ? await prisma.vendor.findUnique({ where: { id: booking.vendorId } })
      : null;

    if (vendor && !vendor.proposalOnly && vendor.approvalStatus !== "APPROVED") {
      return NextResponse.json({ error: "This merchant cannot accept payments yet." }, { status: 409 });
    }

    if (vendor?.proposalOnly) {
      return NextResponse.json({ error: PILOT_PROPOSAL_NO_ORDERS }, { status: 409 });
    }

    if (booking.paymentProvider === LIVE_CASH_PROVIDER) {
      return NextResponse.json({ error: "Cash on delivery was selected. No online payment has been opened." }, { status: 409 });
    }
    if (booking.paymentProvider === CASH_REHEARSAL_PROVIDER) {
      return NextResponse.json({ error: "Cash was selected for this order. Online payments are unavailable." }, { status: 409 });
    }

    // Existing checkouts keep their original provider across a platform switch.
    const provider = booking.paymentProvider === "paystack" ? "paystack"
      : booking.stripeSessionId ? "stripe" : resolveProvider(requestedProvider);
    const available = availablePaymentProviders();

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

    if (provider === "paystack") {
      const { createPaystackCheckout } = await import("@/lib/paystack-payments");
      return NextResponse.json({ mode: "paystack", provider, available, ...await createPaystackCheckout(bookingId) });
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
      testMode: !session.livemode,
    });
  } catch (err) {
    const message = getErrorMessage(err, "Checkout failed");
    console.error("[api/checkout]", message);
    const status =
      message === "Booking not found"
        ? 404
        : message === "Already paid"
          ? 400
          // The order moved under the checkout (cancelled, credit applied):
          // the customer refreshes and tries again. A conflict, not an outage.
          : /^Order changed|changed while checkout was opening/.test(message)
            ? 409
            : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

const _get = async (req: Request) => {
  const showCash = cashIntakeAllowed(process.env, CASH_INTAKE_WIRED) &&
    isCashCustomer(process.env, await resolveIdentity(req).catch(() => null));
  return NextResponse.json({
    available: availablePaymentProviders(),
    provider: paymentProvider(),
    mode: paymentMode(),
    currency: "zar",
    ...(showCash ? { cashLive: true } : {}),
    ...((loopbackCashRequest(req) || authenticatedCashScope(req)) ? { cashRehearsal: true } : {}),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export const POST = observed("/api/checkout", _post);

export const GET = observed("/api/checkout", _get);
