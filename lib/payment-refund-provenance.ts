import type { Prisma } from "@prisma/client";
import { classifyStoredPayment,paymentProvenanceSelect,type StoredPayment } from "@/lib/payment-provenance";

/** Written only after the verified full live refund handler. Existing REFUNDED
 * flags, charge receipts and unsigned observations cannot supply this proof. */
export const VERIFIED_FULL_LIVE_REFUND="Verified full live refund.";
export const paymentRefundProvenanceSelect={
  ...paymentProvenanceSelect,
  paystackAttempt:{select:{...paymentProvenanceSelect.paystackAttempt.select,refundId:true,refundStatus:true}},
  paymentEvents:{...paymentProvenanceSelect.paymentEvents,
    where:{OR:[...paymentProvenanceSelect.paymentEvents.where.OR,{type:{startsWith:"refund."}},{type:"charge.refunded"}]},
    select:{...paymentProvenanceSelect.paymentEvents.select,detail:true}},
} satisfies Prisma.BookingSelect;
export type StoredRefundPayment=Omit<StoredPayment,"paystackAttempt"|"paymentEvents">&{
  paystackAttempt?:(NonNullable<StoredPayment["paystackAttempt"]>&{refundId?:unknown;refundStatus?:unknown})|null;
  paymentEvents?:(NonNullable<StoredPayment["paymentEvents"]>[number]&{detail?:unknown})[]|null;
};
export type RefundProvenance="NOT_RECORDED"|"VERIFIED_FULL_LIVE"|"SANDBOX_OBSERVATION"|"REVIEW_REQUIRED";
export function refundProvenance(row:StoredRefundPayment|null|undefined):RefundProvenance {
  if(!row)return "REVIEW_REQUIRED";
  const events=(row.paymentEvents??[]).filter(event=>event&&event.status!=="IGNORED"&&
    (event.type==="charge.refunded"||(typeof event.type==="string"&&event.type.startsWith("refund."))));
  const log=row.aiAgentLog&&typeof row.aiAgentLog==="object"&&!Array.isArray(row.aiAgentLog)?row.aiAgentLog as Record<string,unknown>:null;
  const attempt=row.paystackAttempt;
  const recorded=row.paymentStatus==="REFUNDED"||row.paymentStatus==="TEST_REFUNDED";
  if(!recorded&&!events.length&&!log?.refund&&attempt?.refundId==null&&attempt?.refundStatus==null)return "NOT_RECORDED";
  const charge=classifyStoredPayment(row);
  if(charge.kind==="SANDBOX"&&row.paymentStatus==="TEST_REFUNDED")return "SANDBOX_OBSERVATION";
  if(row.paymentStatus!=="REFUNDED"||charge.kind!=="LIVE_VERIFIED"||!events.length)return "REVIEW_REQUIRED";
  // A pending, foreign, partially processed or contradictory observation is
  // not evidence of money returned. Exact marker alone is insufficient.
  if(!events.every(event=>event.status==="PROCESSED"&&event.detail===VERIFIED_FULL_LIVE_REFUND&&
      event.bookingId===row.id&&event.provider===row.paymentProvider&&event.amountCents===charge.chargeCents&&
      typeof event.currency==="string"&&event.currency.toLowerCase()==="zar"&&
      (row.paymentProvider==="stripe"?
        event.type==="charge.refunded"&&event.paymentIntentId===row.stripePaymentIntentId&&
          typeof event.providerEventId==="string"&&event.providerEventId.startsWith("evt_"):
        row.paymentProvider==="paystack"&&event.type==="refund.processed"&&attempt?.refundStatus==="processed"&&
          typeof attempt.refundId==="string"&&/^\d+$/.test(attempt.refundId)&&
          event.providerEventId===`paystack:refund:${attempt.refundId}`&&event.paymentIntentId===attempt.transactionId)))return "REVIEW_REQUIRED";
  return "VERIFIED_FULL_LIVE";
}
