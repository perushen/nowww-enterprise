import { isTestPaymentStatus } from "@/lib/test-payment";
import { matchesQuotedPaymentMode,stripeReceiptMode } from "@/lib/quoted-payment-mode";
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
  stripeSettlementReceipt,
} from "@/lib/payments";
import { getErrorMessage } from "@/lib/api";
import { reviewedCheckoutAmount } from "@/lib/checkout-receipt";
import { observed } from "@/lib/observed-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Client-side success page confirmation (also covered by webhooks). */
const _get = async (req: Request) => {
  const query=new URL(req.url).searchParams;
  const scopes=query.getAll("scope"),self=scopes[0]==="self";
  if(scopes.length>1||(scopes.length===1&&!self))return NextResponse.json({error:"Invalid checkout scope"},{status:400});
  const expectedBooking=query.get("bookingId");
  const sessionId=query.get("session_id");
  if (!sessionId||query.getAll("session_id").length!==1||(self&&(!expectedBooking||query.getAll("bookingId").length!==1))) {
    return NextResponse.json({ error: "session_id required" }, { status: 400 });
  }

  if (!hasStripe()) {
    return NextResponse.json({ error: "Payment provider unavailable" }, { status: 503 });
  }

  try {
    const identity = await resolveIdentity(req);
    if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const local=self&&expectedBooking?await prisma.booking.findUnique({where:{id:expectedBooking}}):null;
    if(self&&(!local||local.id!==expectedBooking||local.userId!==identity.userId||local.paymentProvider!=="stripe"||local.stripeSessionId!==sessionId))
      return NextResponse.json({error:"Booking not found"},{status:404});
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const bookingId = session.metadata?.bookingId;
    const booking = bookingId ? await prisma.booking.findUnique({ where: { id: bookingId } }) : null;
    if (!booking || booking.userId !== identity.userId) return NextResponse.json({ error: "Booking not found" }, { status: 404 });

    const due=self?reviewedCheckoutAmount(booking):null;
    if(self&&(booking.id!==expectedBooking||bookingId!==expectedBooking||booking.paymentProvider!=="stripe"||booking.stripeSessionId!==sessionId
      ||session.id!==sessionId||session.metadata?.userId!==identity.userId||session.currency!=="zar"
      ||(session.payment_status!=="paid"&&(due===null||session.amount_total!==due))
      ||typeof session.livemode!=="boolean"||!["paid","unpaid"].includes(session.payment_status)||!["open","complete","expired"].includes(session.status||"")))
      return NextResponse.json({error:"Could not verify payment. Check Orders before trying again."},{status:502});
    if(session.payment_status!=="paid"&&!matchesQuotedPaymentMode(booking,stripeReceiptMode(session)))throw new PaymentMismatchError("Payment mode does not match the order. Contact support.");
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
        if(self&&(due===null||session.amount_total!==due))throw new PaymentMismatchError("Could not verify payment amount. Check Orders before trying again.");
      } catch (err) {
        // The provider says paid but the session does not match the order. Record
        // it for an operator instead of settling on mismatched facts. An
        // infrastructure failure is not recorded as a decision.
        if (err instanceof PaymentMismatchError) {
          await recordClientConfirmation({ ...receipt, status: "NEEDS_REVIEW", detail: err.message });
        }
        throw err;
      }

      let settled;
      try{settled = await markBookingPaid({
        bookingId,
        stripeSessionId: session.id,
        stripePaymentIntentId: pi,
        mode: "stripe",
        verifiedPaymentMode: stripeReceiptMode(session),
        verifiedSettlement: stripeSettlementReceipt(session),
      });}catch(error){if(error instanceof PaymentMismatchError)await recordClientConfirmation({...receipt,status:"NEEDS_REVIEW",detail:error.message});throw error;}
      if(self&&(!settled||settled.id!==bookingId||settled.userId!==identity.userId||(stripeReceiptMode(session)==="test"?!isTestPaymentStatus(settled.paymentStatus):!["PAID","REFUNDED"].includes(settled.paymentStatus))))throw new PaymentMismatchError();
      bookingStatus = settled?.status ?? bookingStatus;
      // Settlement outside the webhook is still a settlement worth recording.
      await recordClientConfirmation({ ...receipt, status: "PROCESSED",...(stripeReceiptMode(session)==="test"?{detail:"Verified test receipt; no real money or fulfilment."}:{}) });
    }

    return NextResponse.json({
      ok: true,
      ...(self?{scope:"self",ownerId:identity.userId,authSubject:identity.supabaseId,provider:"stripe",sessionId,amountCents:due,currency:"ZAR"}:{}),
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

const confirmation=observed("/api/checkout/confirm",_get);
export async function GET(req:Request){
 const response=await confirmation(req);
 response.headers.set("Cache-Control","private, no-store");
 return response;
}
