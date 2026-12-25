import type { Prisma } from "@prisma/client";
import { matchesAtomicSettlementLedger } from "@/lib/ledger";
import { sameReviewedJson } from "@/lib/reviewed-confirmation";
import type { StoredPayment } from "@/lib/payment-provenance";

const MAX_LOTS=500;
const cents=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v);
export type SettlementProofDb=Pick<Prisma.TransactionClient,"rewardEntry"|"booking"|"ledgerEntry"|"bookingEvent">;
export async function exactRewardDebitRows(db:Pick<Prisma.TransactionClient,"rewardEntry">,booking:{id:string;userId:string;creditAppliedCents:number},status:"RESERVED"|"POSTED"){
 if(!Number.isSafeInteger(booking.creditAppliedCents)||booking.creditAppliedCents<=0)return null;
 // An already-posted debit alongside a new reservation is not a fresh spend.
 const rows=await db.rewardEntry.findMany({where:{bookingId:booking.id,kind:"REDEMPTION",
   OR:[{status:"RESERVED"},{status:"POSTED",amountCents:{lt:0}}]},take:MAX_LOTS+1});
 if(!Array.isArray(rows)||rows.length>MAX_LOTS||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!r.id||!r.reference))throw new Error("Credit inventory needs reconciliation. No credit was applied.");
 if(!rows.length||rows.some(r=>r.bookingId!==booking.id||r.userId!==booking.userId||r.status!==status||
    r.kind!=="REDEMPTION"||r.currency!=="zar"||!r.lotId||!cents(r.amountCents)||r.amountCents>=0)||
    new Set(rows.map(r=>r.lotId)).size!==rows.length)return null;
 const total=rows.reduce((sum,r)=>sum-r.amountCents,0);
 return Number.isSafeInteger(total)&&total===booking.creditAppliedCents?rows.sort((a,b)=>a.id.localeCompare(b.id)):null;
}

/** Live debit and ledger readback, independent of mutable reward qualification.
 * This helper never creates entries or backfills historic payment evidence. */
export async function currentRewardSettlementMatches(db:SettlementProofDb,row:StoredPayment){
 if(row.creditAppliedCents===0)return true;
 if(typeof row.id!=="string"||typeof row.userId!=="string"||typeof row.creditAppliedCents!=="number")return false;
 const rows=await exactRewardDebitRows(db,{id:row.id,userId:row.userId,creditAppliedCents:row.creditAppliedCents},"POSTED");
 const proof=(row.aiAgentLog as {rewardSettlement?:{debits?:unknown;provider?:unknown;reference?:unknown;paymentIntentId?:unknown;chargedCents?:unknown}}|null)?.rewardSettlement;
 if(!rows||!proof||!sameReviewedJson(proof.debits,rows.map(r=>({id:r.id,lotId:r.lotId,reference:r.reference,amountCents:r.amountCents})))||
   typeof proof.provider!=="string"||typeof proof.reference!=="string"||typeof proof.paymentIntentId!=="string"||typeof proof.chargedCents!=="number")return false;
 return matchesAtomicSettlementLedger(db,row.id,{provider:proof.provider,reference:proof.reference,paymentIntentId:proof.paymentIntentId,amountCents:proof.chargedCents});
}
