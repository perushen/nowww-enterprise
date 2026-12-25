import {requireVerifiedRewardReservation} from "@/lib/rewards/lot-provenance";
import { VERIFIED_FULL_LIVE_REFUND } from "@/lib/payment-refund-provenance";
import { currentRewardSpendMatches, readFinancialProvenance } from "@/lib/payment-provenance-server";
import { isTestPaymentStatus, knownTestPayment, TEST_PAYMENT_MESSAGE } from "@/lib/test-payment";
import { quotedPaymentMode, requireQuotedPaymentMode, matchesQuotedPaymentMode } from "@/lib/quoted-payment-mode";
import { recheckQuotedPaymentMode } from "@/lib/quoted-payment-mode-server";
import { requireCommercePaymentSnapshot, recheckCommercePaymentSnapshot, requireNoSettlementSnapshotReview, guardVerifiedCommerceSettlement, CommerceSettlementReviewError, isCommerce, recordHeldCommerceRefund, type VerifiedCommerceSettlementReceipt } from "@/lib/commerce-payment-snapshot";
import { reviewedCheckoutAmount, type CheckoutReview } from "@/lib/checkout-receipt";
import { canonicalPaystackReference,classifyStoredPayment } from "@/lib/payment-provenance";
import type { Booking, PaystackAttempt, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appUrl, hasPaystack, paystackMode } from "@/lib/env";
import { markBookingPaid, PaymentMismatchError } from "@/lib/payments";
import { recordBookingEvent } from "@/lib/booking-events";
import { postFullRefundReversal } from "@/lib/ledger";
import { amountDueCents } from "@/lib/rewards/redemption";
import { PaystackError, paystackCheckoutUrl, paystackRequest, verifyPaystackTransaction, type PaystackRefund, type PaystackTransaction } from "@/lib/paystack";

// What is due, not what the order is worth: reward credit the platform funded is
// not charged to the card.
const amount = (booking: Booking) => amountDueCents(booking);
export const paystackReference = (bookingId: string, mode: string) => canonicalPaystackReference(bookingId,mode);
const duplicate = (e: unknown) => (e as { code?: string })?.code === "P2002";

/**
 * `expectedCents` defaults to what the booking says is due. The one caller that
 * passes it is a payment that landed after cancellation, where the booking no
 * longer says what was due when the checkout was opened (see below).
 */
export function validatePaystackPayment(transaction: PaystackTransaction, attempt: PaystackAttempt, booking: Booking, expectedCents: number = amount(booking)) {
  let metadata: { bookingId?: string; userId?: string } | null = null;
  try { metadata = typeof transaction.metadata === "string" ? JSON.parse(transaction.metadata) : transaction.metadata; } catch { /* Reject below. */ }
  if (!["test","live"].includes(transaction.domain) || booking.paymentProvider !== "paystack" || booking.stripeSessionId || transaction.reference !== attempt.reference ||
      attempt.bookingId !== booking.id || !matchesQuotedPaymentMode(booking,transaction.domain) || transaction.status !== "success" || transaction.domain !== attempt.mode ||
      !Number.isSafeInteger(transaction.amount) || transaction.amount !== expectedCents || transaction.amount !== attempt.amountCents ||
      transaction.currency !== "ZAR" || attempt.currency !== "ZAR" || booking.currency.toUpperCase() !== "ZAR" ||
      metadata?.bookingId !== booking.id || metadata?.userId !== booking.userId ||
      (attempt.transactionId&&attempt.transactionId!==String(transaction.id))||!/^[0-9]+$/.test(String(transaction.id))) throw new PaymentMismatchError("Paystack payment does not match the booking.");
}

export async function createPaystackCheckout(bookingId: string, review?:CheckoutReview) {
  if (!hasPaystack()) throw new Error("Paystack checkout is awaiting account configuration.");
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { user: true, vendor: true } });
  if (!booking || booking.id!==bookingId || (review&&booking.userId!==review.ownerId)) throw new Error("Booking not found");
  if(review&&reviewedCheckoutAmount(booking)!==review.amountCents)throw new Error("Order changed. Refresh before paying.");
  if(isTestPaymentStatus(booking.paymentStatus))throw new Error(TEST_PAYMENT_MESSAGE);
  if (["PAID", "REFUNDED"].includes(booking.paymentStatus) || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new Error("Order is closed or already paid.");
  if ((booking.vendorId && !booking.vendor) || (booking.vendor && (booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED"))) throw new Error("This merchant cannot accept payments yet.");
  if (booking.stripeSessionId || (booking.paymentProvider && booking.paymentProvider !== "paystack")) throw new Error("This order already uses another payment provider.");
  await requireCommercePaymentSnapshot(booking);
  await requireNoSettlementSnapshotReview(booking);
  await requireVerifiedRewardReservation(prisma,booking);
  const total = amount(booking);
  if (!Number.isSafeInteger(total) || total < 100 || booking.currency.toUpperCase() !== "ZAR") throw new Error("Invalid rand checkout amount.");
  if (!booking.user.email || booking.user.email.endsWith("@nowww.local")) throw new Error("A verified email is required for checkout.");
  const mode = paystackMode();
  const bound=quotedPaymentMode(booking)!=="unbound";
  if(bound)requireQuotedPaymentMode(booking,mode);
  let attempt = await prisma.paystackAttempt.findUnique({ where: { bookingId } });
  let fresh = false;
  if (!attempt) {
    try {
      attempt = await prisma.$transaction(async tx => {
        // creditAppliedCents is part of the claim because `total` was worked out
        // from it: credit applied since the read would have the provider charge
        // more than is due. The claim fails and the customer retries instead.
        const claimed = await tx.booking.updateMany({ where: { id: bookingId, ...(review?{userId:review.ownerId,totalCents:booking.totalCents,currency:booking.currency}:{}), status: { notIn: ["CANCELLED", "COMPLETED"] }, paymentStatus: { in: ["UNPAID", "PENDING", "FAILED"] }, stripeSessionId: null, creditAppliedCents: booking.creditAppliedCents, OR: [{paymentProvider:null},{paymentProvider:"paystack"}] }, data: { paymentProvider: "paystack", paymentStatus: "PENDING" } });
        if (!claimed.count) throw new Error("Order changed. Refresh before paying.");
        await recheckCommercePaymentSnapshot(booking,"paystack",tx);
        await requireVerifiedRewardReservation(tx,booking);
        if(bound)await recheckQuotedPaymentMode(booking,"paystack",paystackMode(),tx);
        return tx.paystackAttempt.create({ data: { bookingId, reference: paystackReference(bookingId, mode), amountCents: total, currency: "ZAR", mode } });
      });
      fresh = true;
    } catch (e) {
      if (!duplicate(e)) throw e;
      attempt = await prisma.paystackAttempt.findUnique({ where: { bookingId } });
    }
  }
  if (!attempt || attempt.mode !== mode || attempt.amountCents !== total || (bound&&(attempt.bookingId!==bookingId||attempt.currency!=="ZAR"||attempt.reference!==paystackReference(bookingId,mode)))) throw new Error("Payment configuration changed. Request a new quote.");
  await recheckCommercePaymentSnapshot(booking,"paystack");
  await requireVerifiedRewardReservation(prisma,booking);
  if(bound)await recheckQuotedPaymentMode(booking,"paystack",paystackMode());
  if (!fresh) {
    if (!attempt.checkoutUrl && Date.now() - attempt.createdAt.getTime() < 60000) throw new Error("Checkout is being prepared. Try again shortly.");
    try {
      const transaction = await verifyPaystackTransaction(attempt.reference);
      if((review||bound)&&(transaction.reference!==attempt.reference||transaction.domain!==attempt.mode||transaction.amount!==attempt.amountCents||transaction.currency!=="ZAR"))throw new PaymentMismatchError();
      if (transaction.status === "success") {
        await confirmPaystackPayment(attempt.reference);
        throw new Error("Payment received. Check Orders for confirmation.");
      }
      if (attempt.checkoutUrl && ["pending", "ongoing", "abandoned", "failed"].includes(transaction.status)) {
        await recheckCommercePaymentSnapshot(booking,"paystack");
  await requireVerifiedRewardReservation(prisma,booking);
        if(bound)await recheckQuotedPaymentMode(booking,"paystack",paystackMode());
        return { url: paystackCheckoutUrl(attempt.checkoutUrl), reference: attempt.reference, reused: true, testMode: mode === "test" };
      }
      throw new Error("Existing payment needs verification. Contact support.");
    } catch (e) {
      // Only a definite missing reference may be retried, always with that same
      // unique reference. Timeouts never justify creating another transaction.
      if (!(e instanceof PaystackError) || e.status !== 404) throw e;
      if(bound&&attempt.checkoutUrl)throw new PaymentMismatchError("Existing payment needs verification. Contact support.");
      if (attempt.checkoutUrl) {
        // Unbound legacy records keep their existing retry path, not unproven credit.
        await requireVerifiedRewardReservation(prisma,booking);
        return { url: paystackCheckoutUrl(attempt.checkoutUrl), reference: attempt.reference, reused: true, testMode: mode === "test" };
      }
    }
  }
  // Do not pin a channel: the provider-hosted page offers dashboard-enabled
  // methods (including eligible wallets) for this session and device.
  await recheckCommercePaymentSnapshot(booking,"paystack");
  await requireVerifiedRewardReservation(prisma,booking);
  if(bound)await recheckQuotedPaymentMode(booking,"paystack",paystackMode());
  const checkout = await paystackRequest<{authorization_url:string;reference:string}>("/transaction/initialize", {
    email: booking.user.email, amount: total, currency: "ZAR", reference: attempt.reference,
    callback_url: `${appUrl()}/checkout/success?provider=paystack${review?"&booking_id="+encodeURIComponent(bookingId):""}`,
    metadata: JSON.stringify({ bookingId, userId: booking.userId, cancel_action: `${appUrl()}/orders?cancelled=1` }),
  });
  if (checkout.reference !== attempt.reference) throw new PaymentMismatchError();
  const url = paystackCheckoutUrl(checkout.authorization_url);
  await prisma.paystackAttempt.update({ where: { id: attempt.id }, data: { checkoutUrl: url, status: "PENDING" } });
  await recordBookingEvent({ bookingId, event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: booking.userId, metadata: {provider:"paystack",reference:attempt.reference,amountCents:total,currency:"ZAR",testMode:mode==="test"} });
  await recheckCommercePaymentSnapshot(booking,"paystack");
  await requireVerifiedRewardReservation(prisma,booking);
  if(bound)await recheckQuotedPaymentMode(booking,"paystack",paystackMode());
  return { url, reference: attempt.reference, reused: false, testMode: mode === "test" };
}

async function paymentRecord(reference: string, bookingId: string, data: { type:string; status:"PROCESSED"|"NEEDS_REVIEW"|"RECEIVED"; amountCents:number; detail?:string; paymentIntentId?:string }, db: Pick<Prisma.TransactionClient, "paymentEvent"> = prisma) {
  await db.paymentEvent.upsert({ where: { providerEventId: reference }, create: {provider:"paystack",providerEventId:reference,bookingId,currency:"zar",...data,processedAt:new Date()}, update: {...data,processedAt:new Date()} });
}

export async function confirmPaystackPayment(reference: string, expected?:{bookingId:string;ownerId:string;amountCents:number;mode:string}) {
  const attempt = await prisma.paystackAttempt.findUnique({ where: { reference }, include: { booking: true } });
  if (!attempt) throw new Error("Payment reference not found");
  if(expected&&(attempt.reference!==reference||attempt.bookingId!==expected.bookingId||attempt.booking.id!==expected.bookingId
    ||attempt.booking.userId!==expected.ownerId||attempt.amountCents!==expected.amountCents||attempt.mode!==expected.mode||attempt.currency!=="ZAR"
    ||attempt.booking.paymentProvider!=="paystack"))throw new PaymentMismatchError();
  const transaction = await verifyPaystackTransaction(reference);
  if(transaction.status!=="success"&&(!matchesQuotedPaymentMode(attempt.booking,transaction.domain)||!matchesQuotedPaymentMode(attempt.booking,attempt.mode)))throw new PaymentMismatchError();
  if(expected&&transaction.status!=="success"&&(transaction.reference!==reference||transaction.domain!==expected.mode||transaction.amount!==expected.amountCents||transaction.currency!=="ZAR"
    ||!["success","failed","abandoned","pending","ongoing"].includes(transaction.status)))throw new PaymentMismatchError();
  // "failed" and "abandoned" are Paystack's final word on this attempt, so the
  // customer is told it did not go through rather than to keep waiting. It is
  // only what this answer says: nothing is written, and the booking stays
  // payable on the same reference.
  if (transaction.status !== "success") return { bookingId: attempt.bookingId, bookingStatus: attempt.booking.status, paymentStatus: ["failed", "abandoned"].includes(transaction.status) ? "failed" : "pending", testMode: attempt.mode === "test" };
  // Cancelling an unpaid order hands its reward credit back and zeroes
  // creditAppliedCents, so the amount due then reads as the full order. A
  // customer who completes the still-open Paystack page pays what was due when
  // it opened -- the attempt's own amount -- and was being reported as a
  // mismatch: charged, never refunded. For a cancelled order the attempt's
  // amount is what is checked; every other check still applies, and the money
  // goes back below. Anything else that does not match still goes to review.
  const paidAfterCancel = attempt.booking.status === "CANCELLED";
  const verifiedSettlement:VerifiedCommerceSettlementReceipt={provider:"paystack",bookingId:attempt.bookingId,ownerId:attempt.booking.userId,reference:transaction.reference,paymentIntentId:String(transaction.id),amountCents:transaction.amount,currency:transaction.currency,mode:transaction.domain};
  try {
    // For marked commerce, first bind the actual paid amount to its stored
    // provider reservation, then compare the current basket. A changed gross
    // must not erase a charge that the provider and reservation agree on.
    const transactionalCredit=transaction.domain==="live"&&attempt.booking.creditAppliedCents>0&&!paidAfterCancel;
    validatePaystackPayment(transaction, attempt, attempt.booking, paidAfterCancel||isCommerce(attempt.booking)||transactionalCredit ? attempt.amountCents : undefined);
    if(!transactionalCredit)await guardVerifiedCommerceSettlement(attempt.booking,verifiedSettlement);
  }
  catch (e) {
    if(e instanceof CommerceSettlementReviewError)throw new PaymentMismatchError(e.message);
    if (e instanceof PaymentMismatchError) await paymentRecord(`paystack:charge:${reference}`,attempt.bookingId,{type:"charge.success",status:"NEEDS_REVIEW",amountCents:transaction.amount,detail:e.message});
    throw e;
  }
  if(transaction.domain==="test"&&["PAID","REFUNDED"].includes(attempt.booking.paymentStatus)||transaction.domain==="live"&&knownTestPayment(attempt.booking))throw new PaymentMismatchError("Provider mode conflicts with recorded settlement.");
  const settled = await markBookingPaid({bookingId:attempt.bookingId,mode:"paystack",provider:"paystack",verifiedPaymentMode:transaction.domain,verifiedSettlement});
  if(!settled||settled.id!==attempt.bookingId||settled.userId!==attempt.booking.userId||(transaction.domain==="test"?!isTestPaymentStatus(settled.paymentStatus):!["PAID","REFUNDED"].includes(settled.paymentStatus)))throw new PaymentMismatchError();
  await prisma.paystackAttempt.update({ where: { id: attempt.id }, data: { status: transaction.domain==="test"?settled.paymentStatus:"PAID", transactionId: String(transaction.id) } });
  await paymentRecord(`paystack:charge:${reference}`,attempt.bookingId,{type:transaction.domain==="test"?"charge.test_success":"charge.success",status:"PROCESSED",amountCents:transaction.amount,paymentIntentId:String(transaction.id),...(transaction.domain==="test"?{detail:"Verified test receipt; no real money or fulfilment."}:{})});
  // Paystack hosted checkouts cannot be expired using Stripe's API. If a
  // customer pays after cancellation, return that money and never dispatch.
  if (transaction.domain==="live"&&settled.status === "CANCELLED") await requestPaystackRefund(attempt.bookingId);
  return { bookingId: attempt.bookingId, bookingStatus: settled?.status ?? attempt.booking.status, paymentStatus: "paid", testMode: attempt.mode === "test" };
}

/** The one exception permits a read of an already uncertain refund response.
 * It cannot authorize a new refund or commercial payout. */
async function hasVerifiedChargeForRefund(bookingId:string,attempt:Pick<PaystackAttempt,"refundId"|"refundStatus"|"reference"|"amountCents">,readOnly:boolean){
  const evidence=await readFinancialProvenance(bookingId);
  if(evidence.verdict.kind==="LIVE_VERIFIED")return true;
  return Boolean(readOnly&&evidence.row&&evidence.verdict.kind==="HELD"&&evidence.verdict.reason==="REVIEW_EVENT_PRESENT"&&await currentRewardSpendMatches(evidence.row)&&
    classifyStoredPayment({...evidence.row,paymentEvents:evidence.row.paymentEvents.filter(e=>!(
      e.type==="refund.unconfirmed"&&e.status==="NEEDS_REVIEW"&&e.provider==="paystack"&&
      e.providerEventId===`paystack:refund-review:${attempt.reference}`&&e.bookingId===bookingId&&
      e.amountCents===attempt.amountCents&&e.currency?.toLowerCase()==="zar"))}).kind==="LIVE_VERIFIED");
}

export async function reconcilePaystackRefund(attempt: PaystackAttempt, refund: PaystackRefund) {
  const transactionId = typeof refund.transaction === "object" ? refund.transaction.id : refund.transaction;
  if (String(transactionId) !== attempt.transactionId || refund.amount !== attempt.amountCents || refund.currency !== attempt.currency || refund.domain !== attempt.mode) {
    await paymentRecord(`paystack:refund:${refund.id}`,attempt.bookingId,{type:"refund.mismatch",status:"NEEDS_REVIEW",amountCents:refund.amount,detail:"Refund does not match the full payment"});
    throw new PaymentMismatchError("Refund requires reconciliation.");
  }
  const booking=await prisma.booking.findUnique({where:{id:attempt.bookingId}});
  if(!booking||booking.id!==attempt.bookingId||booking.paymentProvider!=="paystack"||!["test","live"].includes(attempt.mode)||
    (attempt.mode==="test"?!isTestPaymentStatus(booking.paymentStatus):knownTestPayment(booking)))throw new PaymentMismatchError("Refund mode does not match recorded settlement.");
  if(attempt.mode==="test"){
    await prisma.paystackAttempt.update({where:{id:attempt.id},data:{refundId:String(refund.id),refundStatus:refund.status}});
    if(refund.status==="processed"){
      await prisma.booking.updateMany({where:{id:booking.id,paymentProvider:"paystack",paymentStatus:"TEST_PAID"},data:{paymentStatus:"TEST_REFUNDED"}});
      const after=await prisma.booking.findUnique({where:{id:booking.id}});
      if(after?.id!==booking.id||after.paymentStatus!=="TEST_REFUNDED")throw new Error("Test refund observation could not be verified.");
    }
    await paymentRecord(`paystack:test-refund:${refund.id}:${refund.status}`,booking.id,{type:"refund.test_observation",status:"PROCESSED",amountCents:refund.amount,paymentIntentId:attempt.transactionId!,detail:"Test refund observation; no real money returned."});
    return refund.status==="processed";
  }
  if(!await hasVerifiedChargeForRefund(booking.id,attempt,!!attempt.refundId||attempt.refundStatus!=null)){
    await paymentRecord(`paystack:refund-provenance:${refund.id}:${refund.status}`,booking.id,
      {type:"refund.provenance_review",status:"NEEDS_REVIEW",amountCents:refund.amount,paymentIntentId:String(transactionId),detail:"Provider refund observed; original charge provenance needs reconciliation."});
    throw new PaymentMismatchError("Refund observation requires historical charge reconciliation.");
  }
  const data = { refundId: String(refund.id), refundStatus: refund.status };
  if (refund.status !== "processed") {
    // The provider read can predate a concurrent settlement. Keep the row
    // lock through the Ops write so an old observation cannot win either race.
    return prisma.$transaction(async tx => {
      const changed = await tx.paystackAttempt.updateMany({
        where: { id: attempt.id, OR: [{ refundStatus: null }, { refundStatus: { notIn: ["processed"] } }] },
        data,
      });
      if (!changed.count) return alreadyRefunded(tx, attempt.bookingId);
      await paymentRecord(`paystack:refund:${refund.id}`, attempt.bookingId, {
        type: `refund.${refund.status}`,
        status: ["failed", "needs-attention"].includes(refund.status) ? "NEEDS_REVIEW" : "RECEIVED",
        amountCents: refund.amount, detail: "Refund has not yet completed.",
      }, tx);
      return false;
    });
  }
  // Cancellation, the webhook and recovery can all observe the same refund.
  // Commit its audit event with the single PAID -> REFUNDED transition.
  await prisma.$transaction(async tx => {
    await tx.paystackAttempt.update({ where: { id: attempt.id }, data });
    const changed = await tx.booking.updateMany({
      where: { id: attempt.bookingId, paymentProvider: "paystack", paymentStatus: "PAID" },
      data: { paymentStatus: "REFUNDED" },
    });
    if (changed.count) {
      await tx.bookingEvent.create({ data: {
        bookingId: attempt.bookingId, event: "REFUND_SUCCEEDED",
        actorType: "PROVIDER", actorId: String(refund.id),
        previousState: "PAID", nextState: "REFUNDED", metadata: { provider: "paystack" },
      } });
    }
  });
  // A retry must still repair any missing ledger entries and provider receipt.
  await prisma.paymentEvent.updateMany({where:{providerEventId:`paystack:refund-review:${attempt.reference}`},data:{status:"IGNORED",detail:"Resolved by a verified full refund",processedAt:new Date()}});
  await paymentRecord(`paystack:refund:${refund.id}`,attempt.bookingId,{type:"refund.processed",status:"PROCESSED",amountCents:refund.amount,paymentIntentId:attempt.transactionId!,detail:VERIFIED_FULL_LIVE_REFUND});
  await postFullRefundReversal(attempt.bookingId,"Paystack full refund");
  return true;
}

async function alreadyRefunded(tx: Prisma.TransactionClient, id: string) {
  const booking = await tx.booking.findUnique({ where: { id }, select: { paymentStatus: true } });
  return booking?.paymentStatus === "REFUNDED";
}

// A timeout or an empty lookup is weaker evidence than any provider response.
// Only unresolved requests may (re)open review, even if the caller read an old attempt.
async function recordUnconfirmedRefund(attempt: PaystackAttempt, detail: string) {
  return prisma.$transaction(async tx => {
    const changed = await tx.paystackAttempt.updateMany({
      where: { id: attempt.id, refundId: null, refundStatus: { in: ["requesting", "unknown"] } },
      data: { refundStatus: "unknown" },
    });
    if (!changed.count) return alreadyRefunded(tx, attempt.bookingId);
    await paymentRecord(`paystack:refund-review:${attempt.reference}`, attempt.bookingId, {
      type: "refund.unconfirmed", status: "NEEDS_REVIEW", amountCents: attempt.amountCents, detail,
    }, tx);
    return false;
  });
}

/**
 * `recordRequest: false` is for a caller that has already put the request on
 * record itself (the recovery sweep), so one request is one REFUND_REQUESTED.
 */
export async function requestPaystackRefund(bookingId: string, opts: { recordRequest?: boolean } = {}) {
  const attempt = await prisma.paystackAttempt.findUnique({where:{bookingId},include:{booking:true}});
  if (!attempt?.transactionId || attempt.booking.paymentProvider !== "paystack") throw new Error("Refund requires a verified payment reference.");
  if(attempt.mode!=="live"||paystackMode()!=="live"||knownTestPayment(attempt.booking))throw new Error("Test or unverified payment cannot request a live refund.");
  const existingRefund=!!attempt.refundId||attempt.refundStatus!=null;
  if(!await hasVerifiedChargeForRefund(bookingId,attempt,existingRefund))throw new PaymentMismatchError("Historical payment evidence requires reconciliation before a refund.");
  if (attempt.booking.paymentStatus === "REFUNDED") return true;
  if (attempt.booking.paymentStatus !== "PAID") throw new Error("Payment has not settled.");
  if (opts.recordRequest !== false) await recordBookingEvent({bookingId,event:"REFUND_REQUESTED",actorType:"SYSTEM",metadata:{provider:"paystack"}});
  if (attempt.refundId) {
    const refund = await paystackRequest<PaystackRefund>(`/refund/${encodeURIComponent(attempt.refundId)}`);
    return reconcilePaystackRefund(attempt,refund);
  }
  // A unique conditional claim spans cancellations, webhook retries and cron.
  // After an uncertain POST, query the provider; never blindly POST a refund twice.
  // If any prior refund request exists, the path below is read-only even if
  // another process changes its bookkeeping status in the meantime.
  const claimed = existingRefund?{count:0}:await prisma.paystackAttempt.updateMany({where:{id:attempt.id,refundStatus:null},data:{refundStatus:"requesting"}});
  if (!claimed.count) {
    const refunds = await paystackRequest<PaystackRefund[]>(`/refund?transaction=${encodeURIComponent(attempt.transactionId)}&perPage=100`);
    const matches = refunds.filter(r => r.amount === attempt.amountCents && r.currency === attempt.currency);
    if (matches.length === 1) return reconcilePaystackRefund(attempt,matches[0]);
    return recordUnconfirmedRefund(attempt, "Refund request is uncertain; verify in Paystack before retrying.");
  }
  let refund: PaystackRefund;
  try {
    refund = await paystackRequest<PaystackRefund>("/refund",{transaction:attempt.transactionId,amount:attempt.amountCents,currency:attempt.currency,merchant_note:`NOWWW cancellation ${bookingId}`});
  } catch (e) {
    if (await recordUnconfirmedRefund(attempt, "Refund response was not confirmed. Check the provider before retrying.")) return true;
    throw e;
  }
  return reconcilePaystackRefund(attempt, refund);
}

export async function handlePaystackWebhook(event: {event?:string;data?:Record<string,unknown>}) {
  if (event.event === "charge.success") {
    const reference = event.data?.reference;
    if (typeof reference !== "string") throw new Error("Missing payment reference");
    return confirmPaystackPayment(reference);
  }
  if (event.event?.startsWith("refund.")) {
    const id = event.data?.id;
    if ((typeof id !== "number" && typeof id !== "string") || !/^[0-9]+$/.test(String(id))) throw new Error("Missing refund ID");
    const refund = await paystackRequest<PaystackRefund>(`/refund/${encodeURIComponent(String(id))}`);
    if(String(refund.id)!==String(id))throw new Error("Refund verification returned a different receipt.");
    const transactionId = typeof refund.transaction === "object" ? refund.transaction.id : refund.transaction;
    const held=await recordHeldCommerceRefund({provider:"paystack",receiptId:String(refund.id),paymentIntentId:String(transactionId),amountCents:refund.amount,currency:refund.currency,mode:refund.domain,providerFull:refund.status==="processed",providerState:refund.status});
    if(held)return {reviewRequired:true,fullRefundObserved:held.full};
    const attempt = await prisma.paystackAttempt.findUnique({where:{transactionId:String(transactionId)}});
    if (!attempt) throw new Error("Refund reference not found");
    const refunded=await reconcilePaystackRefund(attempt,refund);
    return attempt.mode==="test"?{testMode:true,refunded}:refunded;
  }
  /**
   * Money leaving, rather than arriving.
   *
   * Handled here so there is one webhook endpoint and one signature check. The
   * event's own status is not believed: readTransferEvent asks the provider what
   * actually happened, and settleTransferPayout only ever moves a PENDING row, so
   * a replayed or out-of-order event changes nothing.
   */
  if (event.event?.startsWith("transfer.")) {
    const transfers = await import("@/lib/paystack-transfers");
    const outcome = await transfers.readTransferEvent(event);
    if (!outcome) return {ignored:true};
    const payouts = await import("@/lib/payouts");
    const moved = await payouts.settleTransferPayout({
      reference: outcome.reference,
      status: outcome.status,
      transferCode: outcome.transferCode,
      note: outcome.status === "REVERSED" ? `Provider reported ${outcome.providerStatus}` : null,
    });
    return {transfer: outcome.status, settled: moved.count};
  }
  return {ignored:true};
}
