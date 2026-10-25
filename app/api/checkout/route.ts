import { resolveIdentity } from "@/lib/auth/identity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl, hasPaystack, hasStripe, paymentMode, paymentProvider, paystackMode, stripeMode } from "@/lib/env";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { checkoutProviders, ownedPaymentProvider, PaymentRoutingError, selectCheckoutProvider } from "@/lib/payment-provider-routing";
import { getErrorMessage } from "@/lib/api";

import { enforceShared } from "@/lib/rate-limit-store";
import {
  availablePaymentProviders,
  createStripeCheckout,
  markBookingPaid,
} from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { ValidationError, only, readJsonObject, requireId } from "@/lib/validate";
import { readX402Config } from "@/lib/x402-config";
import { inspectX402MainnetReadiness } from "@/lib/x402-mainnet-readiness";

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
  if (!["auto", "stripe", "paystack", "demo", "x402", "x402-mainnet"].includes(requestedProvider)) {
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
      include: { paystackAttempt: { select: { id: true } } },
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

    const originalProvider = ownedPaymentProvider(booking);
    if (originalProvider === "x402-mainnet" || requestedProvider === "x402-mainnet") {
      if (identity.mode !== "supabase") return NextResponse.json({ error: "Verified sign-in is required for mainnet checkout." }, { status: 401 });
      if (originalProvider && originalProvider !== "x402-mainnet")
        return NextResponse.json({ error: "Original provider owns this order. No replacement payment is permitted." }, { status: 409 });
      if (!originalProvider && !inspectX402MainnetReadiness().ready)
        return NextResponse.json({ error: "Mainnet USDC checkout is not approved for release." }, { status: 503 });
      return NextResponse.json({
        mode: "x402-mainnet", provider: "x402-mainnet", testMode: false,
        url: `${appUrl()}/checkout/x402/mainnet?bookingId=${encodeURIComponent(bookingId)}`,
      }, { headers: { "Cache-Control": "private, no-store" } });
    }

    if (originalProvider === "x402" || requestedProvider === "x402") {
      if (originalProvider && originalProvider !== "x402") return NextResponse.json({ error: "This order already uses another payment provider. Check its original payment status." }, { status: 409 });
      if (!originalProvider && !readX402Config().available) return NextResponse.json({ error: "Test crypto payments are not available in this environment." }, { status: 503 });
      // This navigates to an explicit review; it neither reserves nor settles a payment.
      return NextResponse.json({ mode: "x402", provider: "x402", testMode: true, url: `${appUrl()}/checkout/x402?bookingId=${encodeURIComponent(bookingId)}` }, { headers: { "Cache-Control": "no-store" } });
    }

    // Existing checkouts keep their original provider across a platform switch.
    const available = checkoutProviders(booking, availablePaymentProviders(), {
      stripe: hasStripe(), paystack: hasPaystack(), demo: isLocalDemoAllowed(),
    });
    const provider = selectCheckoutProvider(booking, requestedProvider, available);
    if (!available.includes(provider)) return NextResponse.json({ error: "The original payment provider is unavailable. Check Orders before paying again.", available }, { status: 503 });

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
    if (err instanceof PaymentRoutingError) return NextResponse.json({ error: err.message }, { status: 409 });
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
  const params = new URL(req.url).searchParams;
  if (params.has("bookingId")) {
    let bookingId: string;
    try { bookingId = requireId({ bookingId: params.get("bookingId") }, "bookingId", "bookingId"); }
    catch (err) {
      if (err instanceof ValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
      throw err;
    }
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, select: {
      userId: true, paymentProvider: true, stripeSessionId: true, stripePaymentIntentId: true,
      paystackAttempt: { select: { id: true } }, paymentStatus: true, status: true, currency: true, aiAgentLog: true,
    } });
    if (!booking || booking.userId !== identity.userId) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    try {
      const owner = ownedPaymentProvider(booking);
      const available = ["PAID", "REFUNDED"].includes(booking.paymentStatus) || ["CANCELLED", "COMPLETED"].includes(booking.status)
        ? [] : checkoutProviders(booking, availablePaymentProviders(), { stripe: hasStripe(), paystack: hasPaystack(), demo: isLocalDemoAllowed() });
      const provider = owner ?? paymentProvider();
      const testOrder = booking.aiAgentLog && typeof booking.aiAgentLog === "object" && !Array.isArray(booking.aiAgentLog) && (booking.aiAgentLog as { testMode?: unknown }).testMode === true;
      const x402Available = Boolean(!owner && testOrder && readX402Config().available && !["PAID", "REFUNDED"].includes(booking.paymentStatus) && !["CANCELLED", "COMPLETED"].includes(booking.status));
      return NextResponse.json({ available, provider, providerLocked: owner !== null, scope: "booking",
        mode: provider === "paystack" ? paystackMode() : provider === "stripe" ? stripeMode() : provider === "x402" ? "test" : provider === "x402-mainnet" ? "live" : "demo", currency: booking.currency.toLowerCase(),
        ...(owner === "x402" || x402Available ? { x402Available, x402Owned: owner === "x402" } : {}),
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      if (err instanceof PaymentRoutingError) return NextResponse.json({ error: err.message }, { status: 409, headers: { "Cache-Control": "no-store" } });
      throw err;
    }
  }
  return NextResponse.json({
    available: availablePaymentProviders(),
    provider: paymentProvider(),
    mode: paymentMode(),
    currency: "zar",
  }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = observed("/api/checkout", _post);

export const GET = observed("/api/checkout", _get);
