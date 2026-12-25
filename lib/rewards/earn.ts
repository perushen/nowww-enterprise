import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MISSIONS, TIERS, TIER_WINDOW_DAYS, rewardsConfig, tierFor, REWARD_RULES_VERSION } from "@/lib/rewards/config";
import { grantReward } from "@/lib/rewards/ledger";
import { qualifyReferral } from "@/lib/rewards/referrals";
import { verifiedRewardPaymentVerdict,rewardPaymentSelect } from "@/lib/rewards/payment-qualification";
import { qualifyingHistory,type QualifyingHistory } from "@/lib/rewards/qualifying-history";

/**
 * Earning, which happens on completion and nowhere else.
 *
 * Not on payment: paying for something that never arrives should not earn
 * anything, and cashback granted at settlement would have to be taken back on
 * every failed delivery. Completion is the moment the customer actually got what
 * they bought.
 *
 * Every grant is idempotent by reference, so a retried completion handler, a
 * duplicate webhook and a second sweep all produce the same single grant.
 */

const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;

 type EarnResult = {
  cashbackCents: number;
  missionCents: number;
  welcomeCents: number;
  missionsCompleted: string[];
  referralQualified: boolean;
};

/**
 * Someone's completed orders in the tier window.
 *
 * Counted, not totalled: a tier that moves faster when you spend more per order is
 * a tier that rewards spending more per order.
 */
function tierFromHistory(history:QualifyingHistory,now=new Date()) {
  const since = new Date(now.getTime() - TIER_WINDOW_DAYS * 86_400_000);
  const inWindow=(row:{createdAt:Date})=>row.createdAt>=since && row.createdAt<=now;
  const orders=history.verified.filter(inWindow).length;
  const tier=tierFor(orders);
  const next=TIERS.find(candidate=>candidate.minOrders>orders)??null;
  return {
    tier:tier.id,label:tier.label,cashbackMultiplier:tier.cashbackMultiplier,
    ordersInWindow:orders,windowDays:TIER_WINDOW_DAYS,measuredAt:now,
    pendingReview:history.unresolved.some(inWindow),
    nextTier:next?{label:next.label,ordersNeeded:next.minOrders-orders}:null,
  };
}
export async function tierSnapshot(userId:string,now=new Date()) {
  return tierFromHistory(await qualifyingHistory(userId),now);
}

function counts(history:QualifyingHistory) {
  const rows=history.verified;
  return {ANY:rows.length,COLLECTION:rows.filter(row=>row.fulfillment==="collection").length,
    RIDE:rows.filter(row=>row.type==="RIDE").length,DISTINCT_SERVICES:new Set(rows.map(row=>row.type)).size};
}

/** Badges and missions are derived from matched live charge receipts only. */
function badgesFromHistory(history:QualifyingHistory) {
  const progress=counts(history);
  return [
    {id:"first-order",label:"First order",earned:progress.ANY>=1},
    {id:"collector",label:"Collected an order",earned:progress.COLLECTION>=1},
    {id:"explorer",label:"Used two services",earned:progress.DISTINCT_SERVICES>=2},
    {id:"regular",label:"Ten orders",earned:progress.ANY>=10},
  ];
}
export async function badgesFor(userId:string) {
  return badgesFromHistory(await qualifyingHistory(userId));
}

function missionsEarned(history:QualifyingHistory) {
  const progress=counts(history);
  return MISSIONS.map(mission=>({mission,progress:progress[mission.qualifier],complete:progress[mission.qualifier]>=mission.target}));
}
function missionsFromHistory(history:QualifyingHistory) {
  const config=rewardsConfig();
  return missionsEarned(history).map(row=>({
    id:row.mission.id,title:row.mission.title,terms:row.mission.terms,
    valueCents:config.enabled?config.missionCents:0,
    progress:Math.min(row.progress,row.mission.target),target:row.mission.target,complete:row.complete,
  }));
}
export async function missionSnapshot(userId:string) {
  return missionsFromHistory(await qualifyingHistory(userId));
}

/** One read gives a coherent owner-scoped progress view. Historic ambiguity is
 * shown explicitly, never converted into a false tier or first order. */
export async function rewardProgress(userId:string) {
  const history=await qualifyingHistory(userId);
  return {tier:tierFromHistory(history),missions:missionsFromHistory(history),badges:badgesFromHistory(history),
    historyReviewRequired:history.unresolved.length>0};
}

/**
 * Grant everything this completed order earned.
 *
 * Failures here never undo a completion: the handover happened, and a reward
 * system is not allowed to be the reason an order does not close. Anything that
 * failed is picked up the next time this runs, because every grant is idempotent.
 */
export async function earnOnCompletion(bookingId: string): Promise<EarnResult> {
  const empty: EarnResult = {
    cashbackCents: 0, missionCents: 0, welcomeCents: 0,
    missionsCompleted: [], referralQualified: false,
  };
  const config = rewardsConfig();
  if (!config.enabled) return empty;

  const outcome=await prisma.$transaction(async tx=>{
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    select: {
      ...rewardPaymentSelect,userId:true,type:true,vendorId:true,
      vendor: { select: { businessName: true } },
    },
  });
  // Only a genuinely completed, paid order earns anything.
  if (!booking || booking.id!==bookingId || booking.status !== "COMPLETED" || booking.paymentStatus !== "PAID") return null;
  // Paid with test money is not paid: credit earned on it would be real value
  // handed out for an order nobody paid for. Same rule the payout balance uses.
  if (await verifiedRewardPaymentVerdict(tx,booking)!=="QUALIFYING") return null;

  const result: EarnResult = { ...empty, missionsCompleted: [] };
  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  const history=await qualifyingHistory(booking.userId,tx);
  if (!history.verified.some(row=>row.id===booking.id))return null;
  const snapshot=tierFromHistory(history);
  const since=snapshot.measuredAt.getTime()-TIER_WINDOW_DAYS*86_400_000;
  const possibleOrders=history.unresolved.filter(row=>row.createdAt.getTime()>=since&&row.createdAt<=snapshot.measuredAt).length;
  const multiplierKnown=tierFor(snapshot.ordersInWindow+possibleOrders).id===snapshot.tier;

  // Cashback, capped per order so one large order is not a windfall, and stated in
  // rand in the reason because "0.5% of 24300" is not something anyone can check.
  if (config.cashbackRate > 0 && totalCents > 0 && multiplierKnown) {
    const raw = Math.floor(totalCents * config.cashbackRate * snapshot.cashbackMultiplier);
    const amount = Math.min(raw, config.cashbackMaxCents);
    const where = booking.vendor?.businessName ? ` from ${booking.vendor.businessName}` : "";
    const granted = await grantReward({
      userId: booking.userId,
      amountCents: amount,
      kind: "ORDER_CASHBACK",
      reason: `${rand(amount)} back on your order${where}`,
      reference: `cashback:${booking.id}`,
      bookingId: booking.id,
      vendorId: booking.vendorId,
      authorization:{source:"VERIFIED_COMPLETION"},
      ruleId: REWARD_RULES_VERSION,
      detail: { tier: snapshot.tier, rate: config.cashbackRate, multiplier: snapshot.cashbackMultiplier },
    },tx);
    if (granted) result.cashbackCents = amount;
  }

  if (config.welcomeCents > 0) {
    // A known sandbox row is excluded; an unresolved historical first order
    // is not proof that this is the first. Preserve existing credit history.
    const previous=history.verified.some(row=>row.id!==booking.id);
    if (!previous && history.unresolved.length===0) {
      const granted = await grantReward({
        userId: booking.userId,
        amountCents: config.welcomeCents,
        kind: "WELCOME",
        reason: `${rand(config.welcomeCents)} welcome credit for your first completed order`,
        // One per account, ever — not one per order that happens to look like a first.
        reference: `welcome:${booking.userId}`,
        bookingId: booking.id,
        authorization:{source:"VERIFIED_COMPLETION"},
      },tx);
      if (granted) result.welcomeCents = config.welcomeCents;
    }
  }

  if (config.missionCents > 0) {
    for (const row of missionsEarned(history)) {
      if (!row.complete) continue;
      const granted = await grantReward({
        userId: booking.userId,
        amountCents: config.missionCents,
        kind: "MISSION",
        reason: `${rand(config.missionCents)} for "${row.mission.title}"`,
        reference: `mission:${row.mission.id}:${booking.userId}`,
        bookingId: booking.id,
        authorization:{source:"VERIFIED_COMPLETION"},
        detail: { missionId: row.mission.id, terms: row.mission.terms },
      },tx);
      if (granted) {
        result.missionCents += config.missionCents;
        result.missionsCompleted.push(row.mission.id);
      }
    }
  }

  return {result,userId:booking.userId,bookingId:booking.id};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  if(!outcome)return empty;
  // Separate atomic referral qualification can be retried after earning without
  // duplicating already committed order credits.
  const referral=await qualifyReferral(outcome.userId,outcome.bookingId);
  outcome.result.referralQualified=Boolean(referral&&!referral.held);
  return outcome.result;
}
