import {verifyRewardReservation} from "@/lib/rewards/lot-provenance";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sameReviewedJson } from "@/lib/reviewed-confirmation";

type Row = { id:string; userId:string; type:string; total:number; totalCents:number|null; currency:string; vendorId:string|null; fulfillment:string; aiAgentLog:unknown; creditAppliedCents:number; status:string; paymentStatus:string };
type Reader = Pick<Prisma.TransactionClient,"booking"|"orderLine">;
type RecheckReader=Reader&Pick<Prisma.TransactionClient,"paymentEvent">;
type ReviewReader = Pick<Prisma.TransactionClient,"paymentEvent">;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const nonnegative=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0;
const unknown=()=>new Error("Could not verify the confirmed basket. Try again shortly.");
export class CommerceSnapshotMismatch extends Error {}
const fail=()=>new CommerceSnapshotMismatch("Order changed. Could not verify the confirmed basket. Check Orders or contact support.");
export function isCommerce(row:Row){
 return row.id.startsWith("noah_")||(object(row.aiAgentLog)&&row.aiAgentLog.source==="noah-commerce");
}
/** Only deterministic Noah commerce bookings use this schema. Other booking
 * types and historical independently-created bookings keep their existing path.
 * Do not repair or reconstruct a damaged snapshot from the current catalogue. */
export async function requireCommercePaymentSnapshot(row:Row,db:Reader=prisma):Promise<void>{
 if(!isCommerce(row))return;
 const log=row.aiAgentLog;
 if(!object(log)||log.source!=="noah-commerce"||!text(log.quoteId)||row.id!=="noah_"+log.quoteId||
    !text(row.userId)||!text(row.vendorId)||log.vendorId!==row.vendorId||!["GROCERY","BEAUTY","FASHION"].includes(row.type)||
    !["collection","delivery"].includes(row.fulfillment)||log.fulfillment!==row.fulfillment||
    !positive(row.totalCents)||row.total!==row.totalCents/100||row.currency!=="zar"||log.totalCents!==row.totalCents||
    !nonnegative(row.creditAppliedCents)||row.creditAppliedCents>row.totalCents||
    !nonnegative(log.transportCents)||(row.fulfillment==="collection"?log.transportCents!==0:log.transportCents<=0)||
    !Array.isArray(log.items)||log.items.length===0)throw fail();
 const expected=[];
 let cents=log.transportCents;
 for(const [index,item] of log.items.entries()){
   if(!object(item)||!text(item.productId)||!text(item.name)||!positive(item.unitCents)||!positive(item.quantity))throw fail();
   const lineTotalCents=item.unitCents*item.quantity;
   if(!positive(lineTotalCents)||!Number.isSafeInteger(cents+lineTotalCents))throw fail();
   cents+=lineTotalCents;
   expected.push({id:row.id+":line:"+index,bookingId:row.id,productId:item.productId,vendorId:row.vendorId,
     nameSnapshot:item.name,categorySnapshot:row.type,unitCents:item.unitCents,quantity:item.quantity,lineTotalCents});
 }
 if(cents!==row.totalCents)throw fail();
 const lines=await db.orderLine.findMany({where:{bookingId:row.id},select:{id:true,bookingId:true,productId:true,vendorId:true,nameSnapshot:true,categorySnapshot:true,unitCents:true,quantity:true,lineTotalCents:true}}).catch(()=>{throw unknown()});
 const byId=new Map(lines.map(line=>[line.id,line]));
 if(lines.length!==expected.length||byId.size!==expected.length||!expected.every(line=>sameReviewedJson(byId.get(line.id),line)))throw fail();
}
/** Re-read after the provider claim, and before issuing/reissuing a URL.
 * Current code has no line updates: compare both immutable records and
 * authoritative amount/owner/provider state rather than using mutable catalogue. */
export async function recheckCommercePaymentSnapshot(original:Row,provider:string,db:RecheckReader=prisma):Promise<void>{
 if(!isCommerce(original)){await requireNoSettlementSnapshotReview(original,db);return;}
 const row=await db.booking.findUnique({where:{id:original.id}}).catch(()=>{throw unknown()});
 if(!row||row.id!==original.id||row.userId!==original.userId||row.type!==original.type||row.vendorId!==original.vendorId||
    row.fulfillment!==original.fulfillment||row.totalCents!==original.totalCents||row.total!==original.total||
    row.currency!==original.currency||row.creditAppliedCents!==original.creditAppliedCents||
    !sameReviewedJson(row.aiAgentLog,original.aiAgentLog)||!["UNPAID","PENDING","FAILED"].includes(row.paymentStatus)||
    !["PENDING","ASSIGNED","IN_PROGRESS","ARRIVED"].includes(row.status)||row.paymentProvider!==provider)throw fail();
 await requireCommercePaymentSnapshot(row,db);
 await requireNoSettlementSnapshotReview(row,db);
}

export const SNAPSHOT_REVIEW_TYPE="settlement.snapshot_review";
export class CommerceSettlementReviewError extends Error {
 constructor(){super("Payment requires review. Check Orders or contact support; do not pay again.");this.name="CommerceSettlementReviewError";}
}
type Receipt={provider:"stripe"|"paystack";reference:string;paymentIntentId:string|null;amountCents:number;currency:string;mode:string;bookingId?:string;ownerId?:string};
export type VerifiedCommerceSettlementReceipt=Receipt;
/** The durable hold remains binding even if an operator merely closes an
 * exception or catalogue data changes. Closing an alert is not reconciliation. */
async function existingReview(row:Row,db:ReviewReader=prisma){
 return db.paymentEvent.findFirst({where:{bookingId:row.id,type:SNAPSHOT_REVIEW_TYPE},select:{id:true}}).catch(()=>{throw unknown()});
}
export async function requireNoSettlementSnapshotReview(row:Row,db:ReviewReader=prisma){
 if(await existingReview(row,db))throw new CommerceSettlementReviewError();
}
export async function recordSettlementSnapshotReview(row:Row,receipt:Receipt,tx?:ReviewReader){
 const providerEventId="settlement_review:"+receipt.provider+":"+receipt.mode+":"+receipt.reference;
 const data={provider:receipt.provider,providerEventId,type:SNAPSHOT_REVIEW_TYPE,bookingId:row.id,
  sessionId:receipt.provider==="stripe"?receipt.reference:null,paymentIntentId:receipt.paymentIntentId,
  amountCents:receipt.amountCents,currency:receipt.currency.toLowerCase(),status:"NEEDS_REVIEW" as const,
  detail:"Verified "+receipt.mode+" provider receipt; confirmed basket or applied reward credit cannot be released. Reconcile charge and any full refund against provider reference; no refund issued by this hold.",
  processedAt:new Date()};
 // Never overwrite or duplicate an existing operator decision. If a duplicate
 // ID has different facts, do not acknowledge the provider event as handled.
 if(tx){
   // PostgreSQL unique violations abort interactive transactions. An empty
   // upsert preserves the prior review decision without aborting a replay.
   const stored=await tx.paymentEvent.upsert({where:{providerEventId},create:data,update:{}});
   if(stored.provider!==data.provider||stored.bookingId!==data.bookingId||stored.type!==data.type||
      stored.sessionId!==data.sessionId||stored.paymentIntentId!==data.paymentIntentId||stored.amountCents!==data.amountCents||stored.currency!==data.currency)throw unknown();
   return;
 }
 try{await prisma.paymentEvent.create({data});}
 catch(error){
  if(!(error&&typeof error==="object"&&"code" in error&&error.code==="P2002"))throw unknown();
  const stored=await prisma.paymentEvent.findUnique({where:{providerEventId}}).catch(()=>{throw unknown()});
  if(!stored||stored.provider!==data.provider||stored.bookingId!==data.bookingId||stored.type!==data.type||
     stored.sessionId!==data.sessionId||stored.paymentIntentId!==data.paymentIntentId||stored.amountCents!==data.amountCents||stored.currency!==data.currency)
    throw unknown();
 }
}
/** A verified provider receipt is money evidence, not a licence to fulfil a
 * damaged basket. Persist a charge-specific review before acknowledging. A DB
 * outage is unknown and must retry, rather than becoming a terminal hold. */
export async function guardVerifiedCommerceSettlement(row:Row,receipt:Receipt){
 const creditNeedsProof=receipt.mode==="live"&&row.creditAppliedCents>0&&row.status!=="CANCELLED"&&!["PAID","REFUNDED"].includes(row.paymentStatus);
 if(!text(receipt.reference)||!positive(receipt.amountCents)||receipt.currency.toLowerCase()!=="zar"||
   !["test","live"].includes(receipt.mode)||(receipt.paymentIntentId!==null&&!text(receipt.paymentIntentId)))throw unknown();
 let damaged=!!await existingReview(row);
 if(!damaged&&!isCommerce(row)&&!creditNeedsProof)return;
 if(!damaged){
  try{await requireCommercePaymentSnapshot(row);
    // A valid snapshot can be different from the amount already received.
    // Late cancellation releases credit; its original attempt amount is
    // independently verified by the provider-specific validator.
    if(row.status!=="CANCELLED"&&receipt.amountCents!==row.totalCents!-row.creditAppliedCents)damaged=true;
    if(creditNeedsProof&&!await verifyRewardReservation(prisma,row))damaged=true;
  }
  catch(error){if(!(error instanceof CommerceSnapshotMismatch))throw error;damaged=true;}
 }
 if(damaged){
  await recordSettlementSnapshotReview(row,receipt);
  throw new CommerceSettlementReviewError();
 }
}

export const SNAPSHOT_REFUND_REVIEW_TYPE="settlement.snapshot_refund_review";
type RefundObservation={provider:"stripe"|"paystack";receiptId:string;paymentIntentId:string;amountCents:number;currency:string;mode:string;providerFull:boolean;providerState:string};
/** Refund webhooks can arrive even when no paid booking was released. Preserve
 * the provider receipt against the original held charge rather than inventing a
 * merchant payout/reversal or silently dropping funds that were returned.
 * A verified refund observation is not yet a reconciled booking or ledger. */
export async function recordHeldCommerceRefund(observation:RefundObservation){
 const holds=await prisma.paymentEvent.findMany({where:{provider:observation.provider,type:SNAPSHOT_REVIEW_TYPE,paymentIntentId:observation.paymentIntentId},take:2}).catch(()=>{throw unknown()});
 if(!holds.length)return null;
 if(!text(observation.receiptId)||!text(observation.paymentIntentId)||!text(observation.currency)||!text(observation.providerState))throw unknown();
 const hold=holds.length===1?holds[0]:null;
 const full=!!hold&&observation.providerFull&&positive(observation.amountCents)&&hold.amountCents===observation.amountCents&&
   hold.currency===observation.currency.toLowerCase()&&["test","live"].includes(observation.mode)&&
   hold.providerEventId.startsWith("settlement_review:"+observation.provider+":"+observation.mode+":");
 const detail=full?"Provider confirms the held charge was fully refunded. Reconcile against the charge and any existing ledger/credit before closing; booking and ledger unchanged.":
   "Provider refund observation needs reconciliation against the held charge (partial, pending, mismatched or ambiguous). Booking and ledger unchanged.";
 const data={provider:observation.provider,providerEventId:"settlement_refund_review:"+observation.provider+":"+observation.receiptId+":"+observation.providerState,
  type:SNAPSHOT_REFUND_REVIEW_TYPE,bookingId:hold?.bookingId??null,paymentIntentId:observation.paymentIntentId,
  sessionId:hold?.sessionId??null,amountCents:Number.isSafeInteger(observation.amountCents)&&observation.amountCents>=0?observation.amountCents:null,
  currency:observation.currency.toLowerCase(),status:"NEEDS_REVIEW" as const,detail,processedAt:new Date()};
 try{await prisma.paymentEvent.create({data});}
 catch(error){
  if(!(error&&typeof error==="object"&&"code" in error&&error.code==="P2002"))throw unknown();
  const stored=await prisma.paymentEvent.findUnique({where:{providerEventId:data.providerEventId}}).catch(()=>{throw unknown()});
  if(!stored||stored.type!==data.type||stored.bookingId!==data.bookingId||stored.paymentIntentId!==data.paymentIntentId||
    stored.provider!==data.provider||stored.amountCents!==data.amountCents||stored.currency!==data.currency)throw unknown();
 }
 return {bookingId:hold?.bookingId??null,full,detail};
}
