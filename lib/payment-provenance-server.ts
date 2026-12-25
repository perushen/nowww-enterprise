import { currentRewardSettlementMatches } from "@/lib/rewards/settlement-proof";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isLocalDemoAllowed } from "@/lib/auth/demo-policy";
import { paymentRefundProvenanceSelect,refundProvenance } from "@/lib/payment-refund-provenance";
import { knownTestPayment } from "@/lib/test-payment";
import { classifyStoredPayment,paymentProvenanceSelect,type StoredPayment } from "@/lib/payment-provenance";

/** A marker alone cannot release a payment after a debit has been altered.
 * An absent or inconsistent current debit remains held, without backfill. */
export async function currentRewardSpendMatches(row:StoredPayment){
 return currentRewardSettlementMatches(prisma,row);
}

/** A paid row must still have the exact charge evidence when a live operation
 * crosses its conditional-write boundary. The demo exception is deliberately
 * restricted to explicit local rehearsal; it NEVER clears a financial payout. */
export async function operationalPaymentGuard(row:StoredPayment):Promise<Prisma.BookingWhereInput|null>{
  if(row.paymentStatus!=="PAID"||typeof row.id!=="string"||!row.id||knownTestPayment(row)||refundProvenance(row)!=="NOT_RECORDED")return null;
  if(isLocalDemoAllowed())return {paymentStatus:"PAID"};
  const observed=await prisma.booking.findUnique({where:{id:row.id},select:paymentRefundProvenanceSelect});
  if(!observed||observed.id!==row.id||observed.paymentStatus!==row.paymentStatus||
    observed.paymentProvider!==row.paymentProvider||observed.totalCents!==row.totalCents||
    observed.creditAppliedCents!==row.creditAppliedCents||observed.currency!==row.currency||
    observed.stripeSessionId!==row.stripeSessionId||observed.stripePaymentIntentId!==row.stripePaymentIntentId||
    classifyStoredPayment(observed).kind!=="LIVE_VERIFIED"||refundProvenance(observed)!=="NOT_RECORDED"||!await currentRewardSpendMatches(observed))return null;
  // Choose a specific already-verified charge event. It cannot disappear or
  // stop being PROCESSED, or a review event arrive, between the read and CAS.
  const charge=observed.paymentEvents.find(e=>e.status==="PROCESSED"&&
    ["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.confirmed_by_client","charge.success"].includes(e.type));
  if(!charge)return null;
  return {
    paymentStatus:"PAID",paymentProvider:observed.paymentProvider,totalCents:observed.totalCents,creditAppliedCents:observed.creditAppliedCents,
    currency:observed.currency,total:observed.total,stripeSessionId:observed.stripeSessionId,stripePaymentIntentId:observed.stripePaymentIntentId,
    aiAgentLog:{equals:observed.aiAgentLog===null?Prisma.AnyNull:observed.aiAgentLog as Prisma.InputJsonValue},
    ...(observed.paystackAttempt?{paystackAttempt:{is:{mode:"live",reference:observed.paystackAttempt.reference,transactionId:observed.paystackAttempt.transactionId,amountCents:observed.paystackAttempt.amountCents,status:"PAID",refundId:null,refundStatus:null}}}:{}),
    paymentEvents:{some:{providerEventId:charge.providerEventId,status:"PROCESSED",provider:charge.provider,bookingId:observed.id,amountCents:charge.amountCents,
      currency:charge.currency,paymentIntentId:charge.paymentIntentId,sessionId:charge.sessionId},
      none:{OR:[
        {type:{in:["settlement.snapshot_review","settlement.snapshot_refund_review"]}},
        {status:"NEEDS_REVIEW"},
        {type:"charge.refunded",status:{not:"IGNORED"}},
        {type:{startsWith:"refund."},status:{not:"IGNORED"}},
        {status:"PROCESSED",type:{in:["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.confirmed_by_client","charge.success","charge.test_success"]},
          NOT:{provider:charge.provider,bookingId:observed.id,amountCents:charge.amountCents,currency:{in:["zar","ZAR"]},paymentIntentId:charge.paymentIntentId,
            sessionId:charge.sessionId,type:{in:charge.provider==="stripe"?["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.confirmed_by_client"]:["charge.success"]},
            ...(charge.provider==="paystack"?{providerEventId:charge.providerEventId}:{})}},
      ]}},
  };
}

export async function readFinancialProvenance(bookingId:string){
  const row=await prisma.booking.findUnique({where:{id:bookingId},select:paymentProvenanceSelect});
  if(row?.id!==bookingId)return {row:null,verdict:classifyStoredPayment(null)};
  const verdict=classifyStoredPayment(row);
  if(verdict.kind==="LIVE_VERIFIED"&&!await currentRewardSpendMatches(row))return {row,verdict:{kind:"HELD" as const,reason:"REWARD_DEBIT_MISMATCH",chargeCents:null}};
  return {row,verdict};
}
