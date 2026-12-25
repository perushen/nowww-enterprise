import {requireVerifiedRewardReservation,RewardReservationReviewError} from "@/lib/rewards/lot-provenance";
import { isTestPaymentStatus, TEST_PAYMENT_MESSAGE } from "@/lib/test-payment";
import { quotedPaymentMode, requireQuotedPaymentMode, stripeReceiptMode } from "@/lib/quoted-payment-mode";
import { requireCommercePaymentSnapshot,requireNoSettlementSnapshotReview } from "@/lib/commerce-payment-snapshot";
import { resolveIdentity } from "@/lib/auth/identity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { appUrl, paymentMode, paymentProvider, stripeMode, paystackMode } from "@/lib/env";
import { getErrorMessage } from "@/lib/api";
import { localFreshStop } from "@/lib/freshstop-pilot";

import { enforceShared } from "@/lib/rate-limit-store";
import {
  availablePaymentProviders,
  createStripeCheckout,
  markBookingPaid,
  resolveProvider,
} from "@/lib/payments";
import { observed } from "@/lib/observed-route";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import { reviewedCheckoutAmount, validCheckoutCents } from "@/lib/checkout-receipt";
import { safeCheckoutUrl } from "@/lib/checkout-url";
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
  const scopes=new URL(req.url).searchParams.getAll("scope");
  if(scopes.length>1||(scopes.length===1&&scopes[0]!=="self"))return NextResponse.json({error:"Invalid checkout scope"},{status:400});
  const self=scopes[0]==="self";
  let body: Record<string, unknown>;
  let bookingId: string;
  try {
    body = await readJsonObject(req);
    // Refused rather than ignored: a field this route does not read is a field
    // the caller believes in, and silence about it is how a client thinks it
    // set something it did not.
    only(body, self?["bookingId","provider","expectedAmountCents"]:["bookingId", "provider"]);
    bookingId = requireId(body, "bookingId", "bookingId");
  } catch (err) {
    if (err instanceof ValidationError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  if(self&&!validCheckoutCents(body.expectedAmountCents))return NextResponse.json({error:"Review the exact rand amount before paying."},{status:400});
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
    if (!booking || booking.id !== bookingId || booking.userId !== identity.userId) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED") {
      return NextResponse.json({ error: "Booking is closed" }, { status: 409 });
    }
    if(isTestPaymentStatus(booking.paymentStatus))return NextResponse.json({error:TEST_PAYMENT_MESSAGE},{status:409});
    if (booking.paymentStatus === "PAID") {
      return NextResponse.json({ error: "Already paid" }, { status: 400 });
    }

    // Fixture provenance persists even when the rehearsal is switched off.
    // Never resolve auto or resume an external session for a no-charge order.
    const log = booking.aiAgentLog;
    if (log && typeof log === "object" && !Array.isArray(log) && log.source === "freshstop-fixture") {
      if (!localFreshStop() || identity.mode !== "demo" || requestedProvider !== "demo" ||
          booking.stripeSessionId || (booking.paymentProvider && booking.paymentProvider !== "demo")) {
        return NextResponse.json({ error: "This order is only available for local demo checkout." }, { status: 409 });
      }
    }

    await requireCommercePaymentSnapshot(booking);
    await requireNoSettlementSnapshotReview(booking);
    await requireVerifiedRewardReservation(prisma,booking);
    const due=self?reviewedCheckoutAmount(booking):null;
    if(self&&(due===null||due!==body.expectedAmountCents))return NextResponse.json({error:"Amount changed. Refresh and review the order before paying."},{status:409});
    const review=due!==null?{ownerId:identity.userId,amountCents:due}:undefined;
    const envelope=self?{scope:"self",ownerId:identity.userId,authSubject:identity.supabaseId,bookingId,amountCents:due,currency:"ZAR"}:{};
    const freshMatches=async(provider:string,sessionId?:string)=>{
      const after=await prisma.booking.findUnique({where:{id:bookingId}});
      if(after?.id===bookingId&&after.userId===identity.userId){await requireCommercePaymentSnapshot(after);await requireNoSettlementSnapshotReview(after);await requireVerifiedRewardReservation(prisma,after);}
      return after?.id===bookingId&&after.userId===identity.userId&&after.vendorId===booking.vendorId&&after.paymentProvider===provider
        &&(!sessionId||after.stripeSessionId===sessionId)&&after.paymentStatus==="PENDING"&&!["CANCELLED","COMPLETED"].includes(after.status)
        &&reviewedCheckoutAmount(after)===due&&quotedPaymentMode(after)===quotedPaymentMode(booking);
    };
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

    if (booking.vendorId && (!vendor || (!vendor.proposalOnly && vendor.approvalStatus !== "APPROVED"))) {
      return NextResponse.json({ error: "This merchant cannot accept payments yet." }, { status: 409 });
    }

    if (vendor?.proposalOnly) {
      return NextResponse.json({ error: PILOT_PROPOSAL_NO_ORDERS }, { status: 409 });
    }

    // Existing checkouts keep their original provider across a platform switch.
    const provider = booking.paymentProvider === "paystack" ? "paystack"
      : booking.stripeSessionId ? "stripe" : resolveProvider(requestedProvider);
    const available = availablePaymentProviders();
    const bound=quotedPaymentMode(booking)!=="unbound";
    if(bound)requireQuotedPaymentMode(booking,provider==="stripe"?stripeMode():provider==="paystack"?paystackMode():"demo");

    if(self&&provider==="demo")return NextResponse.json({error:"Demo settlement is not a customer payment."},{status:409});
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
        booking: updated && { ...updated, pickupCode: undefined, otpCode: undefined },
        url: `${appUrl()}/checkout/success?booking_id=${bookingId}&demo=1&provider=demo`,
      });
    }

    if (provider === "paystack") {
      const { createPaystackCheckout } = await import("@/lib/paystack-payments");
      const opened=await createPaystackCheckout(bookingId,review);
      if(bound)requireQuotedPaymentMode(booking,opened.testMode===true?"test":opened.testMode===false?"live":"unknown");
      if(self){
        const attempt=await prisma.paystackAttempt.findUnique({where:{bookingId}});
        if(!attempt||attempt.bookingId!==bookingId||attempt.reference!==opened.reference||attempt.amountCents!==due||attempt.currency!=="ZAR"
          ||!["test","live"].includes(attempt.mode)||opened.testMode!==(attempt.mode==="test")||attempt.checkoutUrl!==opened.url||!await freshMatches("paystack"))
          return NextResponse.json({error:"Checkout could not be verified. Refresh before paying."},{status:409});
        const url=safeCheckoutUrl(opened.url,"paystack");
        return NextResponse.json({mode:"paystack",provider,available,...opened,...envelope,url});
      }
      return NextResponse.json({ mode: "paystack", provider, available, ...opened });
    }
    const { session, reused } = await createStripeCheckout(bookingId,review);
    if(bound)requireQuotedPaymentMode(booking,stripeReceiptMode(session));
    if (!session.url) {
      return NextResponse.json(
        { error: "Stripe did not return a checkout URL" },
        { status: 502 },
      );
    }
    if(self&&(session.metadata?.bookingId!==bookingId||session.metadata?.userId!==identity.userId||session.amount_total!==due
      ||session.currency!=="zar"||session.status!=="open"||session.payment_status!=="unpaid"||typeof session.livemode!=="boolean"
      ||typeof session.id!=="string"||!session.id.startsWith("cs_")||!await freshMatches("stripe",session.id)))
      return NextResponse.json({error:"Checkout could not be verified. Refresh before paying."},{status:409});
    return NextResponse.json({
      ...envelope,
      mode: "stripe",
      provider: "stripe",
      reused,
      available,
      url: self?safeCheckoutUrl(session.url,"stripe"):session.url,
      sessionId: session.id,
      testMode: !session.livemode,
    });
  } catch (err) {
    if(err instanceof RewardReservationReviewError)return NextResponse.json({error:err.message},{status:409});
    const message = getErrorMessage(err, "Checkout failed");
    console.error("[api/checkout]", message);
    const status =
      message === "Booking not found"
        ? 404
        : message === "Already paid"
          ? 400
          // The order moved under the checkout (cancelled, credit applied):
          // the customer refreshes and tries again. A conflict, not an outage.
          : /^Order changed|^Payment mode changed|^Payment requires review|changed while checkout was opening/.test(message)
            ? 409
            : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

const _get = async () => {
  return NextResponse.json({
    available: availablePaymentProviders(),
    provider: paymentProvider(),
    mode: paymentMode(),
    currency: "zar",
  });
}

const checkoutPost=observed("/api/checkout", _post);
export async function POST(req:Request){
 const response=await checkoutPost(req);
 response.headers.set("Cache-Control","private, no-store");
 return response;
}

export const GET = observed("/api/checkout", _get);
