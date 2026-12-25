import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { knownTestPayment } from "@/lib/test-payment";

const STRIPE_CHARGE_TYPES=["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.confirmed_by_client"];
const PAYSTACK_CHARGE_TYPES=["charge.success","charge.test_success"];
const REVIEW_TYPES=["settlement.snapshot_review","settlement.snapshot_refund_review"];
const CHARGE_TYPES=[...STRIPE_CHARGE_TYPES,...PAYSTACK_CHARGE_TYPES];
export const MAX_PROVENANCE_EVENTS=100;

export const paymentProvenanceSelect={
  id:true,userId:true,status:true,paymentStatus:true,paymentProvider:true,total:true,totalCents:true,creditAppliedCents:true,currency:true,
  stripeSessionId:true,stripePaymentIntentId:true,aiAgentLog:true,
  paystackAttempt:{select:{bookingId:true,mode:true,reference:true,transactionId:true,amountCents:true,currency:true,status:true}},
  paymentEvents:{where:{OR:[{type:{in:[...CHARGE_TYPES,...REVIEW_TYPES]}},{status:"NEEDS_REVIEW"}]},
    select:{provider:true,providerEventId:true,type:true,bookingId:true,sessionId:true,paymentIntentId:true,amountCents:true,currency:true,status:true},
    orderBy:[{receivedAt:"desc"},{id:"desc"}],take:MAX_PROVENANCE_EVENTS+1},
} satisfies Prisma.BookingSelect;

export type ProvenanceKind="LIVE_VERIFIED"|"SANDBOX"|"HELD"|"CONFLICT"|"UNKNOWN";
export type PaymentProvenance={kind:ProvenanceKind;reason:string;chargeCents:number|null};
type EventRow={provider?:unknown;providerEventId?:unknown;type?:unknown;bookingId?:unknown;sessionId?:unknown;paymentIntentId?:unknown;amountCents?:unknown;currency?:unknown;status?:unknown};
type Attempt={bookingId?:unknown;mode?:unknown;reference?:unknown;transactionId?:unknown;amountCents?:unknown;currency?:unknown;status?:unknown};
export type StoredPayment={
  id?:unknown;userId?:unknown;status?:unknown;paymentStatus?:unknown;paymentProvider?:unknown;total?:unknown;totalCents?:unknown;creditAppliedCents?:unknown;currency?:unknown;
  stripeSessionId?:unknown;stripePaymentIntentId?:unknown;aiAgentLog?:unknown;paystackAttempt?:Attempt|null;paymentEvents?:EventRow[]|null;
};
const result=(kind:ProvenanceKind,reason:string,chargeCents:number|null=null):PaymentProvenance=>({kind,reason,chargeCents});
const object=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const positive=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const nonnegative=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const zar=(x:unknown)=>typeof x==="string"&&x.toLowerCase()==="zar";
const text=(x:unknown):x is string=>typeof x==="string"&&!!x;
export const canonicalPaystackReference=(id:string,mode:string)=>`nowww-${mode}-${createHash("sha256").update(id).digest("hex").slice(0,40)}`;

/** Historical provider receipts cannot establish that the platform-funded
 * discount was actually spent. The new atomic marker binds the exact debit
 * set; no legacy PAID row is retroactively certified. */
export function hasAtomicRewardSettlementProof(row:StoredPayment):boolean{
 if(row.creditAppliedCents===0)return true;
 if(!positive(row.creditAppliedCents)||!positive(row.totalCents)||!text(row.id)||!text(row.userId))return false;
 const proof=object(object(row.aiAgentLog)?.rewardSettlement);
 const reference=row.paymentProvider==="stripe"?row.stripeSessionId:row.paystackAttempt?.reference;
 const intent=row.paymentProvider==="stripe"?row.stripePaymentIntentId:row.paystackAttempt?.transactionId;
 if(!proof||proof.version!=="reward-settlement-v1"||proof.bookingId!==row.id||proof.ownerId!==row.userId||
  proof.grossCents!==row.totalCents||proof.appliedCents!==row.creditAppliedCents||
  proof.chargedCents!==row.totalCents-row.creditAppliedCents||proof.currency!=="zar"||proof.mode!=="live"||
  proof.provider!==row.paymentProvider||!text(reference)||proof.reference!==reference||!text(intent)||proof.paymentIntentId!==intent||
  !Array.isArray(proof.debits)||!proof.debits.length||proof.debits.length>500)return false;
 const ids=new Set<string>(),lots=new Set<string>(),refs=new Set<string>();let total=0;
 for(const value of proof.debits){
  const debit=object(value);
  if(!debit||!text(debit.id)||!text(debit.lotId)||!text(debit.reference)||!Number.isSafeInteger(debit.amountCents)||
    typeof debit.amountCents!=="number"||debit.amountCents>=0||ids.has(debit.id)||lots.has(debit.lotId)||refs.has(debit.reference))return false;
  ids.add(debit.id);lots.add(debit.lotId);refs.add(debit.reference);total-=debit.amountCents;
 }
 return Number.isSafeInteger(total)&&total===row.creditAppliedCents;
}

/**
 * Classify persisted observations only. Neither a PAID flag nor today’s
 * configured key proves money arrived. A live key marker plus the exact,
 * processed charge event and persisted session/attempt are required. Unknown
 * or contradicted records remain visible and cannot authorize a payment.
 * The historical charge verdict is NOT proof of refund, fulfilment or payout.
 */
export function classifyStoredPayment(row:StoredPayment|null|undefined):PaymentProvenance {
  if(!row)return result("UNKNOWN","BOOKING_UNAVAILABLE");
  const log=object(row.aiAgentLog),payment=object(log?.payment);
  const attempt=row.paystackAttempt;
  const provider=row.paymentProvider;
  const events=Array.isArray(row.paymentEvents)&&row.paymentEvents.every(e=>e&&typeof e==="object")?row.paymentEvents:null;
  const hasTest=knownTestPayment(row)||log?.testMode===true||attempt?.mode==="test"||provider==="demo"||provider==="proposal"||
    events?.some(e=>e.type==="charge.test_success"||(text(e.sessionId)&&e.sessionId.startsWith("cs_test_")))===true;
  const hasLive=attempt?.mode==="live"||payment?.receiptMode==="live"||(text(row.stripeSessionId)&&row.stripeSessionId.startsWith("cs_live_"))||events?.some(e=>(text(e.sessionId)&&e.sessionId.startsWith("cs_live_"))||(text(e.providerEventId)&&e.providerEventId.startsWith("paystack:charge:nowww-live-")))===true;
  if(events?.some(e=>REVIEW_TYPES.includes(String(e.type))||e.status==="NEEDS_REVIEW"))return result("HELD","REVIEW_EVENT_PRESENT");
  if(hasTest&&hasLive)return result("CONFLICT","TEST_AND_LIVE_MARKERS");
  if(hasTest)return result("SANDBOX","TEST_OR_NONCOMMERCIAL_MARKER");
  if(!["PAID","REFUNDED"].includes(String(row.paymentStatus)))return result("UNKNOWN","NOT_RECORDED_PAID");
  if(!text(row.id)||!positive(row.totalCents)||typeof row.total!=="number"||row.total!==row.totalCents/100||
    !nonnegative(row.creditAppliedCents)||row.creditAppliedCents>=row.totalCents||!zar(row.currency))return result("UNKNOWN","ORDER_AMOUNT_UNVERIFIED");
  if(!events||events.length>MAX_PROVENANCE_EVENTS)return result("UNKNOWN","CHARGE_EVENTS_UNVERIFIED");
  if(events.some(e=>!e||e.bookingId!==row.id))return result("CONFLICT","FOREIGN_EVENT");
  if((payment?.receiptMode!==undefined&&payment.receiptMode!=="live")||(payment?.provider!==undefined&&payment.provider!==provider))
    return result("CONFLICT","RECEIPT_MARKER_MISMATCH");
  const processed=events.filter(e=>e.status==="PROCESSED"&&CHARGE_TYPES.includes(String(e.type)));
  let due=row.totalCents-row.creditAppliedCents;
  if(provider==="stripe"){
    if(attempt)return result("CONFLICT","COMPETING_PROVIDER_ATTEMPT");
    if(!text(row.stripeSessionId)||!/^cs_live_[A-Za-z0-9_]+$/.test(row.stripeSessionId)||
      !text(row.stripePaymentIntentId)||!/^pi_[A-Za-z0-9_]+$/.test(row.stripePaymentIntentId))
      return result("UNKNOWN","STRIPE_LIVE_REFERENCE_UNVERIFIED");
    if(!processed.length)return result("UNKNOWN","PROCESSED_CHARGE_MISSING");
    const match=(e:EventRow)=>e.provider==="stripe"&&STRIPE_CHARGE_TYPES.includes(String(e.type))&&
      e.sessionId===row.stripeSessionId&&e.paymentIntentId===row.stripePaymentIntentId&&
      e.amountCents===due&&zar(e.currency)&&text(e.providerEventId)&&
      (e.type==="checkout.session.confirmed_by_client"?e.providerEventId===`session_confirm:${row.stripeSessionId}`:e.providerEventId.startsWith("evt_"));
    if(!processed.every(match))return result("CONFLICT","STRIPE_CHARGE_MISMATCH");
    if(!hasAtomicRewardSettlementProof(row))return result("HELD","REWARD_COMMIT_UNVERIFIED");
    return result("LIVE_VERIFIED","MATCHED_LIVE_STRIPE_CHARGE",due);
  }
  if(provider==="paystack"){
    if(row.stripeSessionId||row.stripePaymentIntentId)return result("CONFLICT","COMPETING_PROVIDER_REFERENCE");
    if(!attempt||attempt.mode!=="live"||attempt.bookingId!==row.id||
      attempt.reference!==canonicalPaystackReference(row.id,"live")||!text(attempt.transactionId)||!/^\d+$/.test(attempt.transactionId)||
      attempt.status!=="PAID"||!positive(attempt.amountCents)||!zar(attempt.currency))
      return result("UNKNOWN","PAYSTACK_LIVE_ATTEMPT_UNVERIFIED");
    // A cancelled checkout may have returned reserved credit before the charge
    // arrived. The original persisted provider attempt, not current credit, is
    // authoritative for a refund; it must never exceed the original order.
    if(row.status==="CANCELLED"&&attempt.amountCents<=row.totalCents)due=attempt.amountCents;
    if(attempt.amountCents!==due)return result("CONFLICT","PAYSTACK_ATTEMPT_AMOUNT_MISMATCH");
    if(!processed.length)return result("UNKNOWN","PROCESSED_CHARGE_MISSING");
    if(!processed.every(e=>e.provider==="paystack"&&e.type==="charge.success"&&
      e.providerEventId===`paystack:charge:${attempt.reference}`&&e.paymentIntentId===attempt.transactionId&&e.amountCents===due&&zar(e.currency)))
      return result("CONFLICT","PAYSTACK_CHARGE_MISMATCH");
    if(!hasAtomicRewardSettlementProof(row))return result("HELD","REWARD_COMMIT_UNVERIFIED");
    return result("LIVE_VERIFIED","MATCHED_LIVE_PAYSTACK_CHARGE",due);
  }
  return result("UNKNOWN","PROVIDER_UNVERIFIED");
}
