import { canPostAtomicSettlement, matchesAtomicSettlementLedger, postAtomicCreditedSettlement } from "@/lib/ledger";
import { Prisma, type Booking, type RewardEntry } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { exactRewardDebitRows, verifiedRewardReservationRows } from "@/lib/rewards/lot-provenance";
import { CommerceSnapshotMismatch, CommerceSettlementReviewError, requireCommercePaymentSnapshot, recordSettlementSnapshotReview, SNAPSHOT_REVIEW_TYPE, type VerifiedCommerceSettlementReceipt } from "@/lib/commerce-payment-snapshot";
import { matchesQuotedPaymentMode } from "@/lib/quoted-payment-mode";
import { canonicalPaystackReference } from "@/lib/payment-provenance";
import { knownTestPayment } from "@/lib/test-payment";
import { sameReviewedJson } from "@/lib/reviewed-confirmation";

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const text=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0;
const retry=()=>new Error("Order changed while settling. Recheck the verified payment.");
function marker(row:Booking,receipt:VerifiedCommerceSettlementReceipt,rows:RewardEntry[]){
 return {version:"reward-settlement-v1",bookingId:row.id,ownerId:row.userId,grossCents:row.totalCents,
   appliedCents:row.creditAppliedCents,chargedCents:receipt.amountCents,currency:"zar",provider:receipt.provider,
   reference:receipt.reference,paymentIntentId:receipt.paymentIntentId,mode:"live",
   debits:rows.map(r=>({id:r.id,lotId:r.lotId,reference:r.reference,amountCents:r.amountCents}))};
}

/** A verified live receipt must not expose a paid booking before its exact
 * discount is spent. A definite mismatch persists a charge review in the same
 * serializable decision; database failures roll everything back and retry.
 * This function accepts only already-provider-verified receipt evidence. */
export async function settleLiveRewardPayment(original:Booking,receipt:VerifiedCommerceSettlementReceipt,mode:string){
 if(receipt.mode!=="live"||!text(receipt.reference)||!text(receipt.paymentIntentId)||
    !Number.isSafeInteger(receipt.amountCents)||receipt.amountCents<=0||receipt.currency.toLowerCase()!=="zar")
   throw retry();
 const outcome=await prisma.$transaction(async tx=>{
   const row=await tx.booking.findUnique({where:{id:original.id}});
   if(!row)throw retry();
   // Cancellation may have released the discount. Retry via the existing
   // paid-after-cancellation refund path, never replenish or spend it here.
   if(row.status==="CANCELLED")throw retry();
   const hold=async()=>{
     await recordSettlementSnapshotReview(row,receipt,tx);
     return {kind:"held" as const};
   };
   if(await tx.paymentEvent.findFirst({where:{bookingId:row.id,type:SNAPSHOT_REVIEW_TYPE},select:{id:true}}))return hold();
   if(row.id!==receipt.bookingId||row.userId!==receipt.ownerId||row.userId!==original.userId||row.paymentProvider!==receipt.provider||knownTestPayment(row)||
      !matchesQuotedPaymentMode(row,"live")||row.currency!=="zar"||!Number.isSafeInteger(row.totalCents)||
      row.total!==row.totalCents!/100||!Number.isSafeInteger(row.creditAppliedCents)||row.creditAppliedCents<=0||
      row.totalCents!-row.creditAppliedCents!==receipt.amountCents||row.creditAppliedCents!==original.creditAppliedCents||
      row.totalCents!==original.totalCents||row.vendorId!==original.vendorId||row.type!==original.type||row.fulfillment!==original.fulfillment)return hold();
   const alreadySettled=["PAID","REFUNDED"].includes(row.paymentStatus);
   if(receipt.provider==="stripe"){
     if(!/^cs_live_[A-Za-z0-9_]+$/.test(receipt.reference)||!/^pi_[A-Za-z0-9_]+$/.test(receipt.paymentIntentId!)||row.stripeSessionId!==receipt.reference||(row.stripePaymentIntentId&&row.stripePaymentIntentId!==receipt.paymentIntentId))return hold();
   }else{
     const attempt=await tx.paystackAttempt.findUnique({where:{bookingId:row.id}});
     if(!attempt||receipt.reference!==canonicalPaystackReference(row.id,"live")||attempt.reference!==receipt.reference||attempt.mode!=="live"||attempt.currency!=="ZAR"||
       attempt.amountCents!==receipt.amountCents||(attempt.transactionId&&attempt.transactionId!==receipt.paymentIntentId)||
       !/^\d+$/.test(receipt.paymentIntentId!)||(!alreadySettled&&(attempt.refundId!==null||attempt.refundStatus!==null)))return hold();
   }
   try{await requireCommercePaymentSnapshot(row,tx);}catch(error){
     if(error instanceof CommerceSnapshotMismatch)return hold();
     throw error;
   }
   if(alreadySettled){
     // No repair/backfill of historical PAID rows. The matching atomic marker
     // and unchanged posted debits are the only idempotent success.
     const rows=await exactRewardDebitRows(tx,row,"POSTED");
     if(!rows||!sameReviewedJson(object(row.aiAgentLog).rewardSettlement,marker(row,receipt,rows))||!await matchesAtomicSettlementLedger(tx,row.id,receipt))return hold();
     return {kind:"settled" as const,row,changed:false};
   }
   if(await tx.paymentEvent.findFirst({where:{bookingId:row.id,OR:[{status:"NEEDS_REVIEW"},
     {type:"charge.refunded",status:{not:"IGNORED"}},{type:{startsWith:"refund."},status:{not:"IGNORED"}}]},select:{id:true}}))return hold();
   if(!["UNPAID","PENDING","FAILED"].includes(row.paymentStatus)||row.status==="COMPLETED"||
      !sameReviewedJson(row.aiAgentLog,original.aiAgentLog))return hold();
   const now=new Date();
   const rows=await verifiedRewardReservationRows(tx,row,now);
   if(!rows||!await canPostAtomicSettlement(tx,row.id))return hold();
   // Bind every debit, not merely the order id. A short write aborts the entire
   // transaction, including the PAID state; no downstream work may escape it.
   for(const debit of rows){
     const spent=await tx.rewardEntry.updateMany({where:{id:debit.id,userId:row.userId,bookingId:row.id,kind:"REDEMPTION",
       status:"RESERVED",lotId:debit.lotId,reference:debit.reference,currency:"zar",amountCents:debit.amountCents},data:{status:"POSTED"}});
     if(spent.count!==1)throw retry();
   }
   const log={...object(row.aiAgentLog),rewardSettlement:marker(row,receipt,rows),payment:{
     mode,receiptMode:"live",provider:receipt.provider,paidAt:now.toISOString(),
     ...(receipt.provider==="stripe"?{sessionId:receipt.reference}:{})}};
   const updated=await tx.booking.updateMany({where:{id:row.id,userId:row.userId,status:row.status,paymentStatus:row.paymentStatus,
     paymentProvider:row.paymentProvider,total:row.total,totalCents:row.totalCents,currency:row.currency,
     creditAppliedCents:row.creditAppliedCents,vendorId:row.vendorId,type:row.type,fulfillment:row.fulfillment,
     stripeSessionId:row.stripeSessionId,stripePaymentIntentId:row.stripePaymentIntentId,
     aiAgentLog:{equals:row.aiAgentLog===null?Prisma.AnyNull:row.aiAgentLog as Prisma.InputJsonValue},
     paymentEvents:{none:{type:SNAPSHOT_REVIEW_TYPE}}},
     data:{paymentStatus:"PAID",paidAt:now,
       ...(row.dispatchReady&&!row.dispatchOpenedAt?{dispatchOpenedAt:now}:{}),
       ...(row.vendorId?{merchantStatus:"PENDING"}:{}),
       ...(receipt.provider==="stripe"?{stripePaymentIntentId:receipt.paymentIntentId}:{}),
       aiAgentLog:log as Prisma.InputJsonValue}});
   if(updated.count!==1)throw retry();
   await postAtomicCreditedSettlement(tx,row.id,row.paymentStatus,receipt);
   const after=await tx.booking.findUniqueOrThrow({where:{id:row.id}});
   if(after.paymentStatus!=="PAID"||!sameReviewedJson(object(after.aiAgentLog).rewardSettlement,marker(row,receipt,rows)))throw retry();
   return {kind:"settled" as const,row:after,changed:true};
 },{isolationLevel:"Serializable"});
 if(outcome.kind==="held")throw new CommerceSettlementReviewError();
 return outcome;
}
