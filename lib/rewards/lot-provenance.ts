import type { Prisma,RewardEntry } from "@prisma/client";
import { exactRewardDebitRows,type SettlementProofDb } from "@/lib/rewards/settlement-proof";
export { exactRewardDebitRows } from "@/lib/rewards/settlement-proof";
import { rewardPaymentSelect,verifiedRewardPaymentVerdict } from "@/lib/rewards/payment-qualification";

const MAX_LOTS=500,MAX_MOVEMENTS=5000;
const obj=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const cents=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value);
const text=(value:unknown):value is string=>typeof value==="string"&&!!value;
const date=(value:unknown):value is Date=>value instanceof Date&&Number.isFinite(value.getTime());
type DB=SettlementProofDb&Pick<Prisma.TransactionClient,"referral">;
export type AwardAuthorization={source:"VERIFIED_COMPLETION"}|{source:"OPERATOR_AUTHORIZED";actor:string};
type AwardFields={userId:string;amountCents:number;kind:string;reference:string;bookingId?:string|null};

/** The server records its award decision, never an assertion sent by a client.
 * Existing rows are not backfilled or retrospectively certified. */
export function rewardAwardMarker(fields:AwardFields,authorization:AwardAuthorization){
 return {version:"reward-award-v1",...authorization,userId:fields.userId,amountCents:fields.amountCents,
  kind:fields.kind,reference:fields.reference,bookingId:fields.bookingId??null};
}
function markerMatches(row:RewardEntry,source:AwardAuthorization["source"]){
 const proof=obj(obj(row.detail)?.awardProof);
 return proof?.version==="reward-award-v1"&&proof.source===source&&proof.userId===row.userId&&
  proof.amountCents===row.amountCents&&proof.kind===row.kind&&proof.reference===row.reference&&
  proof.bookingId===row.bookingId&&(source!=="OPERATOR_AUTHORIZED"||text(proof.actor));
}
const distinct=(values:(string|null|undefined)[])=>[...new Set(values.filter(text))];
function exactRows<T extends {id:string}>(rows:T[],limit:number){
 if(!Array.isArray(rows)||rows.length>limit||new Set(rows.map(row=>row.id)).size!==rows.length||rows.some(row=>!text(row.id)))throw new Error("Credit inventory needs reconciliation. No credit was applied.");
 return rows;
}
const positiveRoot=(row:RewardEntry)=>row.lotId===null&&row.currency==="zar"&&cents(row.amountCents)&&row.amountCents>0&&text(row.userId)&&text(row.reference);
const baseOrderKinds=["ORDER_CASHBACK","WELCOME","MISSION"] as const;
const referralKinds=["REFERRAL_REFERRER","REFERRAL_FRIEND"] as const;
const isReferral=(row:RewardEntry)=>referralKinds.some(kind=>kind===row.kind);
const isOrder=(row:RewardEntry)=>baseOrderKinds.some(kind=>kind===row.kind);
const refundDebitReference=(row:RewardEntry)=>row.reference.endsWith(":refund")?row.reference.slice(0,-7):null;

export type LotReviewReason="SOURCE_REVIEW"|"LEDGER_REVIEW"|"REFUND_REVIEW"|null;
export type InventoryLot={grant:RewardEntry;remainingCents:number;availableCents:number;reviewCents:number;
 reservedCents:number;reviewReservedCents:number;reviewReason:LotReviewReason};
export async function readRewardLotInventory(db:DB,userId:string,now:Date){
 if(!text(userId)||!date(now))throw new Error("Credit inventory is unavailable.");
 const grants=exactRows(await db.rewardEntry.findMany({where:{userId,status:"POSTED",lotId:null,amountCents:{gt:0},
   OR:[{expiresAt:null},{expiresAt:{gt:now}}]},orderBy:[{expiresAt:"asc"},{createdAt:"asc"},{id:"asc"}],take:MAX_LOTS+1}),MAX_LOTS);
 if(grants.some(g=>g.userId!==userId||!positiveRoot(g)||g.status!=="POSTED"||!date(g.createdAt)||
    (g.expiresAt!==null&&(!date(g.expiresAt)||g.expiresAt<=now))))throw new Error("Credit inventory is incomplete.");
 const movements=grants.length?exactRows(await db.rewardEntry.findMany({where:{lotId:{in:grants.map(g=>g.id)},
   status:{in:["POSTED","RESERVED"]}},take:MAX_MOVEMENTS+1}),MAX_MOVEMENTS):[];
 if(movements.some(m=>!m.lotId||!grants.some(g=>g.id===m.lotId)))throw new Error("Credit movement inventory is incomplete.");

 // Fresh recovery lots can only be tied to their exact prior posted debit and
 // original (possibly expired) source lot. No arbitrary replacement credit.
 const recoveryRefs=distinct(grants.filter(g=>g.kind==="SERVICE_RECOVERY").map(refundDebitReference));
 const oldDebits=recoveryRefs.length?exactRows(await db.rewardEntry.findMany({where:{reference:{in:recoveryRefs}},take:MAX_LOTS+1}),MAX_LOTS):[];
 const sourceIds=distinct(oldDebits.map(d=>d.lotId));
 const sourceLots=sourceIds.length?exactRows(await db.rewardEntry.findMany({where:{id:{in:sourceIds}},take:MAX_LOTS+1}),MAX_LOTS):[];
 const roots=[...grants,...sourceLots];
 const referralIds=distinct(roots.filter(isReferral).map(g=>g.referralId));
 const referrals=referralIds.length?exactRows(await db.referral.findMany({where:{id:{in:referralIds}},take:MAX_LOTS+1}),MAX_LOTS):[];
 const pairs=referralIds.length?exactRows(await db.rewardEntry.findMany({where:{referralId:{in:referralIds},kind:{in:[...referralKinds]},lotId:null,amountCents:{gt:0}},take:MAX_LOTS*2+1}),MAX_LOTS*2):[];
 const bookingIds=distinct([...roots,...movements.filter(m=>m.amountCents>0),...oldDebits].map(r=>r.bookingId).concat(referrals.map(r=>r.qualifiedBookingId)));
 const bookings=bookingIds.length?exactRows(await db.booking.findMany({where:{id:{in:bookingIds}},select:{...rewardPaymentSelect,userId:true},take:bookingIds.length+1}),bookingIds.length):[];
 const byBooking=new Map(bookings.map(b=>[b.id,b]));
 const verdicts=new Map<string,Awaited<ReturnType<typeof verifiedRewardPaymentVerdict>>>();
 for(const b of bookings)verdicts.set(b.id,await verifiedRewardPaymentVerdict(db,b));
 const byReferral=new Map(referrals.map(r=>[r.id,r]));
 const debitMap=new Map([...movements,...oldDebits].filter(d=>d.amountCents<0).map(d=>[d.reference,d]));
 const sourceMap=new Map(sourceLots.map(g=>[g.id,g]));
 const refundVerified=(bookingId:string|null,owner:string)=>{const b=bookingId?byBooking.get(bookingId):null;return !!b&&b.userId===owner&&verdicts.get(b.id)==="REFUNDED_VERIFIED";};
 const qualifies=(bookingId:string|null,owner:string)=>{const b=bookingId?byBooking.get(bookingId):null;return !!b&&b.userId===owner&&verdicts.get(b.id)==="QUALIFYING";};

 function referralProof(g:RewardEntry){
  const r=g.referralId?byReferral.get(g.referralId):null;
  if(!r||r.status!=="REWARDED"||r.heldForReview||r.referrerId===r.refereeId||!date(r.qualifiedAt)||!date(r.rewardedAt)||
    r.rewardedAt>now||r.qualifiedAt>r.rewardedAt||!r.qualifiedBookingId||r.qualifiedBookingId!==g.bookingId||!qualifies(r.qualifiedBookingId,r.refereeId))return false;
  const plan=obj(obj(r.riskFlags)?.rewardPlan);
  if(!plan||!cents(plan.referrerCents)||!cents(plan.refereeCents)||plan.referrerCents<0||plan.refereeCents<0||plan.referrerCents>100000||plan.refereeCents>100000||
     !text(plan.ruleId)||!text(plan.releaseAt)||!Number.isFinite(Date.parse(plan.releaseAt))||
     Date.parse(plan.releaseAt)<r.qualifiedAt.getTime()||Date.parse(plan.releaseAt)>r.rewardedAt.getTime())return false;
  const expected=[{userId:r.referrerId,kind:"REFERRAL_REFERRER",reference:`referral:${r.id}:referrer`,amount:plan.referrerCents},
   {userId:r.refereeId,kind:"REFERRAL_FRIEND",reference:`referral:${r.id}:referee`,amount:plan.refereeCents}].filter(x=>x.amount>0);
  const actual=pairs.filter(p=>p.referralId===r.id);
  return actual.length===expected.length&&actual.some(p=>p.id===g.id)&&expected.every(e=>actual.some(p=>
    positiveRoot(p)&&p.userId===e.userId&&p.kind===e.kind&&p.reference===e.reference&&p.amountCents===e.amount&&
    p.ruleId===plan.ruleId&&p.bookingId===r.qualifiedBookingId&&(p.status==="POSTED"||(p.status==="VOIDED"&&obj(p.detail)?.voidReason==="expired"))));
 }
 function baseProof(g:RewardEntry){
  if(!positiveRoot(g)||!(g.status==="POSTED"||(g.status==="VOIDED"&&obj(g.detail)?.voidReason==="expired")))return false;
  if(g.kind==="OPERATOR_GRANT"){
    if(g.bookingId!==null||g.referralId!==null)return false;
    const actor=obj(g.detail)?.grantedBy;
    const legacy=text(actor)&&g.reference.startsWith(`operator:${actor}:`)&&g.reference.endsWith(`:${g.userId}`)&&
      /^\d+$/.test(g.reference.slice(`operator:${actor}:`.length,-(`:${g.userId}`.length)));
    return markerMatches(g,"OPERATOR_AUTHORIZED")||legacy;
  }
  if(isOrder(g))return markerMatches(g,"VERIFIED_COMPLETION")&&qualifies(g.bookingId,g.userId);
  if(isReferral(g))return referralProof(g);
  return false;
 }
 function exactReturn(g:RewardEntry,m:RewardEntry,debit:RewardEntry|undefined){
  return !!debit&&debit.kind==="REDEMPTION"&&debit.status==="POSTED"&&debit.currency==="zar"&&debit.userId===g.userId&&
   m.userId===g.userId&&m.currency==="zar"&&m.status==="POSTED"&&cents(debit.amountCents)&&debit.amountCents===-m.amountCents&&
   debit.bookingId===m.bookingId&&debit.lotId===g.id&&m.reference===`${debit.reference}:refund`&&refundVerified(m.bookingId,g.userId);
 }
 function rootProof(g:RewardEntry){
  if(g.kind!=="SERVICE_RECOVERY")return baseProof(g);
  const ref=refundDebitReference(g),debit=ref?debitMap.get(ref):undefined;
  const source=debit?.lotId?sourceMap.get(debit.lotId):undefined;
  // Chains beyond one recovery are preserved for manual reconciliation rather
  // than inferred recursively. The original source must have expired.
  return !!source&&!!debit&&baseProof(source)&&source.userId===g.userId&&date(source.expiresAt)&&source.expiresAt<=g.createdAt&&
    exactReturn(source,g,debit);
 }
 const lots:InventoryLot[]=grants.map(g=>{
  const drawn=movements.filter(m=>m.lotId===g.id);
  let negative=0,positive=0,unverifiedPositive=0,reserved=0,invalid=false;
  for(const m of drawn){
   if(!cents(m.amountCents)||m.userId!==userId||m.currency!=="zar"||!text(m.reference)||!["POSTED","RESERVED"].includes(m.status)){invalid=true;continue;}
   if(m.amountCents<0){
    if(!["REDEMPTION","CLAWBACK","EXPIRY"].includes(m.kind)||(m.status==="RESERVED"&&m.kind!=="REDEMPTION"))invalid=true;
    negative+=m.amountCents;if(m.status==="RESERVED")reserved-=m.amountCents;
   }else if(m.amountCents>0){
    const ref=refundDebitReference(m);
    if(m.kind==="REDEMPTION"&&ref&&exactReturn(g,m,debitMap.get(ref)))positive+=m.amountCents;
    else {unverifiedPositive+=m.amountCents;invalid=true;}
   }else invalid=true;
  }
  if(![negative,positive,unverifiedPositive,reserved].every(Number.isSafeInteger))throw new Error("Credit ledger amounts require reconciliation.");
  const recorded=g.amountCents+negative+positive+unverifiedPositive;
  if(!Number.isSafeInteger(recorded))throw new Error("Credit ledger amounts require reconciliation.");
  const remaining=Math.min(g.amountCents,Math.max(0,recorded));
  if(recorded>g.amountCents||recorded<0)invalid=true;
  const proof=rootProof(g);
  const reason:LotReviewReason=invalid?"LEDGER_REVIEW":!proof?"SOURCE_REVIEW":null;
  return {grant:g,remainingCents:remaining,availableCents:reason?0:remaining,reviewCents:reason?remaining:0,reservedCents:reserved,
    reviewReservedCents:reason?reserved:0,reviewReason:reason};
 });
 return lots;
}

/** Re-prove an existing discount before opening or handing back a provider link.
 * This does not remove credit, charge more, or alter a provider session. */
export async function verifiedRewardReservationRows(db:DB,booking:{id:string;userId:string;creditAppliedCents:number},now=new Date()){
 const rows=await exactRewardDebitRows(db,booking,"RESERVED");
 if(!rows)return null;
 const inventory=await readRewardLotInventory(db,booking.userId,now);
 return rows.every(r=>inventory.some(l=>l.grant.id===r.lotId&&l.reviewReason===null&&l.reservedCents>=-r.amountCents))?rows:null;
}
export async function verifyRewardReservation(db:DB,booking:{id:string;userId:string;creditAppliedCents:number},now=new Date()){
 if(!Number.isSafeInteger(booking.creditAppliedCents)||booking.creditAppliedCents<0)return false;
 if(booking.creditAppliedCents===0)return true;
 return !!await verifiedRewardReservationRows(db,booking,now);
}
export class RewardReservationReviewError extends Error{
 constructor(){super("Applied reward credit needs verification. Refresh your order or contact support before paying.");}
}
export async function requireVerifiedRewardReservation(db:DB,booking:{id:string;userId:string;creditAppliedCents:number}){
 if(booking.creditAppliedCents===0)return;
 try{if(await verifyRewardReservation(db,booking))return;}catch{/* Unknown is not cleared. */}
 throw new RewardReservationReviewError();
}
