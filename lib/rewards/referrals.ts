import {readRewardLotInventory} from "@/lib/rewards/lot-provenance";
import {VERIFIED_FULL_LIVE_REFUND} from "@/lib/payment-refund-provenance";
import { Prisma } from "@prisma/client";
import { verifiedRewardPaymentVerdict,rewardPaymentSelect } from "@/lib/rewards/payment-qualification";
import { qualifyingHistory } from "@/lib/rewards/qualifying-history";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { rewardsConfig, REWARD_RULES_VERSION } from "@/lib/rewards/config";

/**
 * Referrals.
 *
 * The most abused mechanism in any consumer app, so the design assumes abuse
 * rather than adding checks afterwards:
 *
 * - Nothing is paid on a signup. It is paid after the friend's first order is
 *   actually completed, and after a hold long enough for a refund to land.
 * - An account can be referred once, ever. The unique index on `refereeId` is what
 *   makes that true; nothing depends on a prior read.
 * - Self-referral is refused outright, including via the same handset — the one
 *   device signal the platform genuinely has.
 * - A referrer over the velocity limit is held for an operator, not silently paid
 *   and not silently dropped. Somebody with forty friends is possible; somebody
 *   with forty friends this week is worth a look.
 * - Everything that made a referral look risky is recorded as a signal, never as a
 *   verdict. An operator decides.
 */

/**
 * A code someone can read out.
 *
 * No vowels so it cannot spell anything unfortunate, and no 0/O or 1/I, which are
 * the characters people get wrong reading aloud.
 */
const ALPHABET = "23456789BCDFGHJKLMNPQRSTVWXYZ";

 function newReferralCode() {
  let body = "";
  for (let i = 0; i < 6; i++) body += ALPHABET[randomInt(0, ALPHABET.length)];
  return `NW${body}`;
}

/** This person's code, allocated on first use and never reused. */
export async function referralCodeFor(userId: string): Promise<string | null> {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { referralCode: true },
  });
  if (!existing) return null;
  if (existing.referralCode) return existing.referralCode;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newReferralCode();
    try {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { referralCode: code },
        select: { referralCode: true },
      });
      return updated.referralCode;
    } catch (err) {
      const duplicate = typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
      if (!duplicate) throw err;
    }
  }
  return null;
}

 type RiskFlag = "SHARED_DEVICE" | "VELOCITY" | "SAME_ACCOUNT" | "REFERRER_UNKNOWN";

/**
 * Whether these two accounts have shared a handset.
 *
 * `PushDevice` moves with the token when a phone is re-registered, and the move is
 * recorded, so a handset that was the referrer's last week and is the referee's
 * today is visible. This is a signal for an operator to weigh, not an accusation:
 * families share phones, and a phone gets sold.
 */
 async function sharedDevice(referrerId: string, refereeId: string) {
  const shared = await prisma.pushDevice.findFirst({
    where: {
      OR: [
        { userId: refereeId, sharedFromUserId: referrerId },
        { userId: referrerId, sharedFromUserId: refereeId },
      ],
    },
    select: { id: true },
  });
  return Boolean(shared);
}

/** How many referrals this account has been paid for inside the window. */
 async function referralVelocity(referrerId: string, now = new Date(), db:Pick<Prisma.TransactionClient,"referral">=prisma) {
  const config = rewardsConfig();
  const since = new Date(now.getTime() - config.referralWindowDays * 86_400_000);
  return db.referral.count({
    where: { referrerId, status: { in: ["QUALIFIED", "REWARDED"] }, createdAt: { gte: since } },
  });
}

 type ClaimOutcome =
  | { ok: true; referralId: string; status: string }
  | { ok: false; reason: string; status: number };

/**
 * Attribute a new account to a code.
 *
 * Nothing is granted here. All this does is record who introduced whom, which is
 * the only part that has to happen early — by the time the friend's first order
 * completes, nobody remembers where they came from.
 */
export async function claimReferral(input: {
  refereeId: string;
  code: string;
  now?: Date;
}): Promise<ClaimOutcome> {
  const code = input.code.trim().toUpperCase();
  if (!/^NW[A-Z0-9]{4,10}$/.test(code)) {
    return { ok: false, reason: "That referral code is not valid.", status: 400 };
  }

  const referrer = await prisma.user.findUnique({
    where: { referralCode: code },
    select: { id: true },
  });
  if (!referrer) return { ok: false, reason: "That referral code is not valid.", status: 404 };
  if (referrer.id === input.refereeId) {
    return { ok: false, reason: "You cannot refer yourself.", status: 409 };
  }

  const already = await prisma.referral.findUnique({
    where: { refereeId: input.refereeId },
    select: { id: true, code: true,status:true },
  });
  if (already) {
    return already.code === code
      ? { ok: true, referralId: already.id, status: already.status }
      : { ok: false, reason: "Your account already has a referral on it.", status: 409 };
  }

  const flags: RiskFlag[] = [];
  if (await sharedDevice(referrer.id, input.refereeId)) flags.push("SHARED_DEVICE");

  try {
    const referral = await prisma.referral.create({
      data: {
        code,
        referrerId: referrer.id,
        refereeId: input.refereeId,
        status: "PENDING",
        riskFlags: flags.length ? { flags } : undefined,
        // A shared handset does not refuse the referral; it stops it paying
        // without a person having looked at it.
        heldForReview: flags.includes("SHARED_DEVICE"),
      },
      select: { id: true, status: true },
    });
    return { ok: true, referralId: referral.id, status: referral.status };
  } catch (err) {
    // Lost a race with another request for the same account.
    const duplicate = typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
    if (!duplicate) throw err;
    const winner = await prisma.referral.findUnique({
      where: { refereeId: input.refereeId },
      select: { id: true, status: true,code:true },
    });
    return winner
      ? winner.code===code?{ ok: true, referralId: winner.id, status: winner.status }:{ok:false,reason:"Your account already has a referral on it.",status:409}
      : { ok: false, reason: "Could not record that referral.", status: 500 };
  }
}

/**
 * The friend completed their first order, so the clock starts.
 *
 * Still nothing paid. Both grants are written as held credit with the hold's end
 * date, so the customer can see exactly what is coming and when, and the sweep
 * releases them when the refund window has passed.
 */
export const referralSelect={id:true,referrerId:true,refereeId:true,status:true,heldForReview:true,
  qualifiedBookingId:true,qualifiedAt:true,rewardedAt:true,riskFlags:true} satisfies Prisma.ReferralSelect;
type ReferralRow=Prisma.ReferralGetPayload<{select:typeof referralSelect}>;
type Tx=Prisma.TransactionClient;
type Plan={referrerCents:number;refereeCents:number;ruleId:string;releaseAt:string;expiryDays:number};
const validDate=(date:unknown):date is Date=>date instanceof Date&&Number.isFinite(date.getTime());
const cents=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
function planFor(row:ReferralRow):Plan|null {
  const raw=(row.riskFlags as {rewardPlan?:unknown}|null)?.rewardPlan;
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const p=raw as Partial<Plan>;
  return cents(p.referrerCents)&&p.referrerCents<=100000&&cents(p.refereeCents)&&p.refereeCents<=100000&&
    cents(p.expiryDays)&&p.expiryDays<=3650&&typeof p.ruleId==="string"&&!!p.ruleId&&
    typeof p.releaseAt==="string"&&validDate(row.qualifiedAt)&&Date.parse(p.releaseAt)>=row.qualifiedAt.getTime()?p as Plan:null;
}
function sides(row:ReferralRow) {
  return [
    {reference:`referral:${row.id}:referrer`,userId:row.referrerId,kind:"REFERRAL_REFERRER" as const},
    {reference:`referral:${row.id}:referee`,userId:row.refereeId,kind:"REFERRAL_FRIEND" as const},
  ];
}
function exactReferral(row:ReferralRow):Prisma.ReferralWhereInput{
  return {id:row.id,referrerId:row.referrerId,refereeId:row.refereeId,status:row.status,
    heldForReview:row.heldForReview,qualifiedBookingId:row.qualifiedBookingId,qualifiedAt:row.qualifiedAt};
}
async function readQualifyingBooking(tx:Tx,row:ReferralRow) {
  if(!row.qualifiedBookingId||row.referrerId===row.refereeId)return "REVIEW";
  const booking=await tx.booking.findUnique({where:{id:row.qualifiedBookingId},select:{...rewardPaymentSelect,userId:true}});
  if(!booking||booking.id!==row.qualifiedBookingId||booking.userId!==row.refereeId)return "REVIEW";
  return verifiedRewardPaymentVerdict(tx,booking);
}
async function referralCredits(tx:Tx,row:ReferralRow,plan:Plan|null) {
  const pair=sides(row);
  const credits=await tx.rewardEntry.findMany({where:{OR:[{reference:{in:pair.map(s=>s.reference)}},
    {referralId:row.id,kind:{in:["REFERRAL_REFERRER","REFERRAL_FRIEND"]}}]}});
  if(credits.length>2||new Set(credits.map(c=>c.reference)).size!==credits.length||
    credits.some(c=>!pair.some(s=>c.reference===s.reference&&c.userId===s.userId&&c.kind===s.kind)||
      c.referralId!==row.id||c.bookingId!==row.qualifiedBookingId||c.currency.toLowerCase()!=="zar"||
      c.lotId!==null||!cents(c.amountCents)||c.amountCents<=0||!["PENDING","POSTED"].includes(c.status)))return null;
  // Old grants keep their original promised amounts. Without a frozen plan,
  // only a complete exact pair is eligible; a missing half is not zero.
  if(!plan)return credits.length===2?credits:null;
  const expected=[plan.referrerCents,plan.refereeCents];
  for(let i=0;i<pair.length;i++){
    const credit=credits.find(c=>c.reference===pair[i].reference);
    if(expected[i]===0?Boolean(credit):!credit||credit.amountCents!==expected[i]||credit.ruleId!==plan.ruleId)return null;
  }
  return credits;
}
async function createReferralCredits(tx:Tx,row:ReferralRow,plan:Plan,now:Date,decisionReason?:string){
  const when=new Date(plan.releaseAt).toLocaleDateString("en-ZA",{day:"numeric",month:"long"});
  const pair=sides(row),amounts=[plan.referrerCents,plan.refereeCents];
  const data=pair.flatMap((s,i)=>amounts[i]>0?[{...s,amountCents:amounts[i],currency:"zar",status:"PENDING" as const,
    reason:decisionReason?`Referral credit approved by NOWWW support: ${decisionReason}`:i===0?`Referral credit for introducing a friend. Available from ${when} after verification.`:
      `Welcome credit from your friend's invitation. Available from ${when} after verification.`,
    referralId:row.id,bookingId:row.qualifiedBookingId,ruleId:plan.ruleId,
    expiresAt:new Date(now.getTime()+plan.expiryDays*86_400_000)}]:[]);
  if(data.length)await tx.rewardEntry.createMany({data,skipDuplicates:true});
  const credits=await referralCredits(tx,row,plan);
  if(!credits||credits.some(c=>c.status!=="PENDING"))throw new Error("Referral credit pair requires reconciliation.");
  return credits;
}
async function transitionReferral(tx:Tx,row:ReferralRow,data:Prisma.ReferralUpdateManyMutationInput){
  const changed=await tx.referral.updateMany({where:exactReferral(row),data});
  return changed.count===1;
}
async function releasePair(tx:Tx,row:ReferralRow,credits:NonNullable<Awaited<ReturnType<typeof referralCredits>>>){
  for(const credit of credits){
    if(credit.status==="POSTED")continue;
    const changed=await tx.rewardEntry.updateMany({where:{id:credit.id,reference:credit.reference,userId:credit.userId,
      referralId:row.id,bookingId:row.qualifiedBookingId,amountCents:credit.amountCents,status:"PENDING"},data:{status:"POSTED"}});
    if(changed.count!==1)throw new Error("Referral credit changed. Retry after reconciliation.");
  }
}
function matured(row:ReferralRow,now:Date,config=rewardsConfig()){
  if(!validDate(row.qualifiedAt))return false;
  const cutoff=row.qualifiedAt.getTime()+config.referralHoldDays*86_400_000;
  const plan=planFor(row);
  return Boolean(plan&&now.getTime()>=Math.max(cutoff,Date.parse(plan.releaseAt)));
}

export async function qualifyReferral(refereeId:string,bookingId:string,now=new Date()) {
  const config=rewardsConfig();
  if(!config.enabled||!validDate(now)||config.referrerCents+config.refereeCents===0)return null;
  return prisma.$transaction(async tx=>{
    const referral=await tx.referral.findUnique({where:{refereeId},select:referralSelect});
    if(!referral||referral.refereeId!==refereeId||referral.referrerId===refereeId||referral.status!=="PENDING"||referral.qualifiedBookingId)return null;
    const history=await qualifyingHistory(refereeId,tx);
    if(history.verified.length!==1||history.verified[0].id!==bookingId||history.unresolved.length)return null;
    const candidate={...referral,qualifiedBookingId:bookingId};
    if(await readQualifyingBooking(tx,candidate)!=="QUALIFYING")return null;
    const velocity=await referralVelocity(referral.referrerId,now,tx);
    const overLimit=velocity>=config.referralsPerWindow;
    const flags=[...((referral.riskFlags as {flags?:string[]}|null)?.flags??[]),...(overLimit?["VELOCITY"]:[])];
    const plan:Plan={referrerCents:config.referrerCents,refereeCents:config.refereeCents,ruleId:REWARD_RULES_VERSION,expiryDays:config.expiryDays,
      releaseAt:new Date(now.getTime()+config.referralHoldDays*86_400_000).toISOString()};
    const held=referral.heldForReview||overLimit;
    if(!await transitionReferral(tx,referral,{status:"QUALIFIED",qualifiedBookingId:bookingId,qualifiedAt:now,heldForReview:held,
      riskFlags:{flags,velocity,rewardPlan:plan}}))return null;
    if(!held)await createReferralCredits(tx,candidate,plan,now);
    return {held,referralId:referral.id};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}

/** Release only exact, matured, owner-bound credit pairs. A pending or
 * ambiguous refund observation cannot release money or void historical credit. */
export async function releaseMaturedReferrals(now=new Date(),take=100) {
  const config=rewardsConfig();
  if(!config.enabled||!validDate(now))return {released:0,rejected:0};
  const cutoff=new Date(now.getTime()-config.referralHoldDays*86_400_000);
  const due=await prisma.referral.findMany({
    where:{status:"QUALIFIED",heldForReview:false,qualifiedAt:{lte:cutoff},riskFlags:{path:["rewardPlan","releaseAt"],not:Prisma.AnyNull}},
    select:{id:true},orderBy:[{qualifiedAt:"asc"},{id:"asc"}],take:Math.min(100,Math.max(1,take)),
  });
  let released=0,rejected=0;
  for(const candidate of due){
    const outcome=await prisma.$transaction(async tx=>{
      const row=await tx.referral.findUnique({where:{id:candidate.id},select:referralSelect});
      if(!row||row.id!==candidate.id||row.status!=="QUALIFIED"||row.heldForReview||!matured(row,now,config))return null;
      const verdict=await readQualifyingBooking(tx,row);
      if(verdict!=="QUALIFYING"&&verdict!=="REFUNDED_VERIFIED")return null;
      const credits=await referralCredits(tx,row,planFor(row));
      if(!credits)return null;
      if(verdict==="REFUNDED_VERIFIED"){
        // A posted historical lot may have been spent. Never silently void it.
        if(credits.some(c=>c.status!=="PENDING"))return null;
        if(!await transitionReferral(tx,row,{status:"REJECTED",rejectedReason:"Verified full refund of the qualifying order."}))return null;
        for(const credit of credits){
          const changed=await tx.rewardEntry.updateMany({where:{id:credit.id,reference:credit.reference,userId:credit.userId,
            referralId:row.id,bookingId:row.qualifiedBookingId,status:"PENDING"},data:{status:"VOIDED",detail:{voidReason:"verified qualifying refund"}}});
          if(changed.count!==1)throw new Error("Referral credit changed. Retry after reconciliation.");
        }
        return "rejected";
      }
      if(!await transitionReferral(tx,row,{status:"REWARDED",rewardedAt:now}))return null;
      await releasePair(tx,row,credits);
      return "released";
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if(outcome==="released")released++;
    if(outcome==="rejected")rejected++;
  }
  return {released,rejected};
}

export async function referralApprovalState(row:ReferralRow,booking:(Prisma.BookingGetPayload<{select:typeof rewardPaymentSelect}>&{userId:string})|null,now=new Date()){
  if(!rewardsConfig().enabled)return "REWARDS_OFF";
  if(row.status!=="QUALIFIED"||!row.qualifiedBookingId)return "AWAITING_ORDER";
  if(!booking||booking.id!==row.qualifiedBookingId||booking.userId!==row.refereeId||row.referrerId===row.refereeId||
      await verifiedRewardPaymentVerdict(prisma,booking)!=="QUALIFYING")return "PAYMENT_REVIEW";
  if(!planFor(row))return "PLAN_REVIEW";
  if(!matured(row,now))return "HOLD_ACTIVE";
  return row.heldForReview?"READY":"AUTOMATIC_REVIEW";
}

/** Operator approval cannot supply missing payment evidence or bypass a hold.
 * Rejection is explicit and may void only still-pending credits, never posted. */
export async function decideHeldReferral(input:{referralId:string;approve:boolean;reason:string;now?:Date}) {
  const now=input.now??new Date(),config=rewardsConfig();
  if(!validDate(now)||input.reason.trim().length<5)return {blocked:"A specific decision reason is required."} as const;
  return prisma.$transaction(async tx=>{
    const row=await tx.referral.findUnique({where:{id:input.referralId},select:referralSelect});
    if(!row||row.id!==input.referralId||!row.heldForReview||!["PENDING","QUALIFIED"].includes(row.status))return null;
    if(!input.approve){
      const pair=sides(row);
      const credits=await tx.rewardEntry.findMany({where:{OR:[{reference:{in:pair.map(s=>s.reference)}},{referralId:row.id,amountCents:{gt:0}}]}});
      if(credits.some(c=>!pair.some(s=>s.reference===c.reference&&s.userId===c.userId&&s.kind===c.kind)||
        c.referralId!==row.id||c.bookingId!==row.qualifiedBookingId||c.status!=="PENDING"))return {blocked:"Existing referral credit requires reconciliation."} as const;
      if(!await transitionReferral(tx,row,{status:"REJECTED",heldForReview:false,rejectedReason:input.reason}))return {blocked:"Referral changed. Refresh before deciding."} as const;
      for(const credit of credits){
        const changed=await tx.rewardEntry.updateMany({where:{id:credit.id,reference:credit.reference,userId:credit.userId,referralId:row.id,status:"PENDING"},
          data:{status:"VOIDED",detail:{voidReason:input.reason}}});
        if(changed.count!==1)throw new Error("Referral credit changed. Retry after reconciliation.");
      }
      return {approved:false} as const;
    }
    if(!config.enabled||row.status!=="QUALIFIED"||await readQualifyingBooking(tx,row)!=="QUALIFYING")
      return {blocked:"A verified completed qualifying order is required. No credit was released."} as const;
    if(!matured(row,now,config))return {blocked:"The referral hold has not ended. No credit was released."} as const;
    const plan=planFor(row);
    if(!plan)return {blocked:"The historical reward plan requires reconciliation."} as const;
    const existingFlags=row.riskFlags&&typeof row.riskFlags==="object"&&!Array.isArray(row.riskFlags)?row.riskFlags:{};
    if(!await transitionReferral(tx,row,{status:"REWARDED",heldForReview:false,rewardedAt:now,
      riskFlags:{...existingFlags,decision:{approved:true,reason:input.reason,decidedAt:now.toISOString()}}}))
      return {blocked:"Referral changed. Refresh before deciding."} as const;
    const credits=await createReferralCredits(tx,row,plan,now,input.reason);
    await releasePair(tx,row,credits);
    return {approved:true} as const;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}


/** Late provider-verified refund: do not revoke a posted lot or fabricate debt.
 * Append only the exact unreserved remainder, record any spent/reserved
 * shortfall for an operator, and preserve the original referral and award. */
export async function reconcileLateReferralRefund(referralId:string,now=new Date()){
 if(!validDate(now)||!rewardsConfig().enabled)return {reconciled:false,clawedBackCents:0,shortfallCents:0};
 const none={reconciled:false,clawedBackCents:0,shortfallCents:0};
 return prisma.$transaction(async tx=>{
   const row=await tx.referral.findUnique({where:{id:referralId},select:referralSelect});
   if(!row||row.id!==referralId||row.status!=="REWARDED"||row.heldForReview||
      !row.qualifiedBookingId||!validDate(row.qualifiedAt)||!validDate(row.rewardedAt)||
      (row.riskFlags as {lateRefundReconciliation?:unknown}|null)?.lateRefundReconciliation||
      await readQualifyingBooking(tx,row)!=="REFUNDED_VERIFIED")return none;
   const plan=planFor(row);
   if(!plan||Date.parse(plan.releaseAt)>row.rewardedAt.getTime())return none;
   const grants=await referralCredits(tx,row,plan);
   if(!grants||!grants.length||grants.some(g=>g.status!=="POSTED"))return none;
   const movements:Array<{lotId:string;userId:string;reference:string;clawedBackCents:number;shortfallCents:number;reservedCents:number}>=[];
   for(const grant of grants){
     const inventory=await readRewardLotInventory(tx,grant.userId,now);
     const lot=inventory.find(l=>l.grant.id===grant.id);
     // An expired, malformed, or already modified legacy grant is an operator
     // case, not a reason to invent a balance or a clawback.
     if(!lot||lot.reviewReason!=="SOURCE_REVIEW"||lot.grant.reference!==grant.reference)return none;
     movements.push({lotId:grant.id,userId:grant.userId,reference:`${grant.reference}:late-refund-clawback`,
       clawedBackCents:lot.remainingCents,shortfallCents:grant.amountCents-lot.remainingCents,reservedCents:lot.reservedCents});
   }
   const posted=movements.filter(m=>m.clawedBackCents>0);
   const clawedBackCents=posted.reduce((sum,m)=>sum+m.clawedBackCents,0);
   const shortfallCents=movements.reduce((sum,m)=>sum+m.shortfallCents,0);
   if(posted.length){
     const created=await tx.rewardEntry.createMany({data:posted.map(m=>({
       userId:m.userId,amountCents:-m.clawedBackCents,currency:"zar",kind:"CLAWBACK",status:"POSTED",lotId:m.lotId,
       reason:"Referral credit removed after verified full refund of the qualifying order.",ruleId:plan.ruleId,reference:m.reference,
       bookingId:row.qualifiedBookingId,referralId:row.id,detail:{shortfallCents:m.shortfallCents,reservedCents:m.reservedCents}
     })),skipDuplicates:true});
     if(created.count!==posted.length)throw new Error("Referral refund credit needs operator reconciliation.");
   }
   const flags=row.riskFlags&&typeof row.riskFlags==="object"&&!Array.isArray(row.riskFlags)?row.riskFlags:{};
   if(!await transitionReferral(tx,row,{riskFlags:{...flags,lateRefundReconciliation:{
     bookingId:row.qualifiedBookingId,checkedAt:now.toISOString(),clawedBackCents,shortfallCents,
     lots:movements.map(({lotId,clawedBackCents,shortfallCents,reservedCents})=>({lotId,clawedBackCents,shortfallCents,reservedCents}))
   }}}))throw new Error("Referral changed during refund reconciliation.");
   return {reconciled:true,clawedBackCents,shortfallCents};
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}

/** Bounded recovery lane. The SQL only identifies candidate records; each
 * exact proof and additive clawback are validated inside its own transaction. */
export async function reconcileLateReferralRefunds(now=new Date(),take=50){
 if(!rewardsConfig().enabled)return {reconciled:0,clawedBackCents:0,shortfallCents:0};
 const candidates=await prisma.$queryRaw<Array<{id:string}>>`
  SELECT r."id" FROM "Referral" r JOIN "Booking" b ON b."id"=r."qualifiedBookingId"
  WHERE r."status"='REWARDED' AND r."heldForReview"=false AND b."paymentStatus"='REFUNDED'
    AND r."riskFlags"->'rewardPlan' IS NOT NULL AND r."riskFlags"->'lateRefundReconciliation' IS NULL
    AND EXISTS(SELECT 1 FROM "PaymentEvent" e WHERE e."bookingId"=b."id" AND e."status"='PROCESSED'
      AND e."detail"=${VERIFIED_FULL_LIVE_REFUND} AND e."type" IN ('charge.refunded','refund.processed'))
  ORDER BY r."rewardedAt", r."id" LIMIT ${Math.max(1,Math.min(50,Math.floor(take)||1))}
 `;
 const result={reconciled:0,clawedBackCents:0,shortfallCents:0};
 for(const candidate of candidates){
  const checked=await reconcileLateReferralRefund(candidate.id,now);
  if(checked.reconciled){result.reconciled++;result.clawedBackCents+=checked.clawedBackCents;result.shortfallCents+=checked.shortfallCents;}
 }
 return result;
}
