import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MISSIONS, TIERS, TIER_WINDOW_DAYS, rewardsConfig, tierFor, REWARD_RULES_VERSION } from "@/lib/rewards/config";
import { grantReward } from "@/lib/rewards/ledger";
import { qualifyReferral } from "@/lib/rewards/referrals";
import { paidInTestMode } from "@/lib/payouts";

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
 async function completedOrderCount(userId: string, now = new Date(), db: Prisma.TransactionClient = prisma) {
  const since = new Date(now.getTime() - TIER_WINDOW_DAYS * 86_400_000);
  return db.booking.count({
    where: { userId, status: "COMPLETED", paymentStatus: "PAID", createdAt: { gte: since } },
  });
}

/** The tier, with the window it was measured over stated alongside it. */
export async function tierSnapshot(userId: string, now = new Date(), db: Prisma.TransactionClient = prisma) {
  const orders = await completedOrderCount(userId, now, db);
  const tier = tierFor(orders);
  const next = TIERS.find((candidate) => candidate.minOrders > orders) ?? null;
  return {
    tier: tier.id,
    label: tier.label,
    cashbackMultiplier: tier.cashbackMultiplier,
    ordersInWindow: orders,
    windowDays: TIER_WINDOW_DAYS,
    measuredAt: now,
    nextTier: next ? { label: next.label, ordersNeeded: next.minOrders - orders } : null,
  };
}

/**
 * Badges: recognition with no monetary value.
 *
 * Derived from what happened rather than stored, so there is nothing to get out of
 * step, and worth nothing on purpose — a badge that buys something is a reward
 * with the terms hidden.
 */
export async function badgesFor(userId: string) {
  const [first, collected, services] = await Promise.all([
    prisma.booking.count({ where: { userId, status: "COMPLETED", paymentStatus: "PAID" } }),
    prisma.booking.count({ where: { userId, status: "COMPLETED", paymentStatus: "PAID", fulfillment: "collection" } }),
    prisma.booking.findMany({
      where: { userId, status: "COMPLETED", paymentStatus: "PAID" },
      select: { type: true },
      distinct: ["type"],
      take: 10,
    }),
  ]);

  return [
    { id: "first-order", label: "First order", earned: first >= 1 },
    { id: "collector", label: "Collected an order", earned: collected >= 1 },
    { id: "explorer", label: "Used two services", earned: services.length >= 2 },
    { id: "regular", label: "Ten orders", earned: first >= 10 },
  ];
}

/** Which of the missions this person has now finished. */
async function missionsEarned(userId: string, db: Prisma.TransactionClient = prisma) {
  const [any, collection, rides, services] = await Promise.all([
    db.booking.count({ where: { userId, status: "COMPLETED", paymentStatus: "PAID" } }),
    db.booking.count({ where: { userId, status: "COMPLETED", paymentStatus: "PAID", fulfillment: "collection" } }),
    db.booking.count({ where: { userId, status: "COMPLETED", paymentStatus: "PAID", type: "RIDE" } }),
    db.booking.findMany({
      where: { userId, status: "COMPLETED", paymentStatus: "PAID" },
      select: { type: true },
      distinct: ["type"],
      take: 10,
    }),
  ]);

  const progress: Record<string, number> = {
    ANY: any,
    COLLECTION: collection,
    RIDE: rides,
    DISTINCT_SERVICES: services.length,
  };

  return MISSIONS.map((mission) => ({
    mission,
    progress: progress[mission.qualifier] ?? 0,
    complete: (progress[mission.qualifier] ?? 0) >= mission.target,
  }));
}

/** What the rewards screen shows about missions, including what is not done yet. */
export async function missionSnapshot(userId: string) {
  const config = rewardsConfig();
  const rows = await missionsEarned(userId);
  return rows.map((row) => ({
    id: row.mission.id,
    title: row.mission.title,
    terms: row.mission.terms,
    valueCents: config.enabled ? config.missionCents : 0,
    progress: Math.min(row.progress, row.mission.target),
    target: row.mission.target,
    complete: row.complete,
  }));
}

/**
 * Grant everything this completed order earned.
 *
 * The optional transaction keeps earned credit with completion accounting.
 * Every grant remains idempotent by its cause and obeys the existing policy gates.
 */
export async function earnOnCompletion(bookingId: string, tx?: Prisma.TransactionClient): Promise<EarnResult> {
  const db = tx ?? prisma;
  const empty: EarnResult = {
    cashbackCents: 0, missionCents: 0, welcomeCents: 0,
    missionsCompleted: [], referralQualified: false,
  };
  const config = rewardsConfig();
  if (!config.enabled) return empty;

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, userId: true, status: true, paymentStatus: true, type: true,
      total: true, totalCents: true, vendorId: true,
      paymentProvider: true, aiAgentLog: true,
      paystackAttempt: { select: { mode: true } },
      vendor: { select: { businessName: true } },
    },
  });
  // Only a genuinely completed, paid order earns anything.
  if (!booking || booking.status !== "COMPLETED" || booking.paymentStatus !== "PAID") return empty;
  // Paid with test money is not paid: credit earned on it would be real value
  // handed out for an order nobody paid for. Same rule the payout balance uses.
  if (paidInTestMode(booking)) return empty;

  const result: EarnResult = { ...empty, missionsCompleted: [] };
  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  const snapshot = await tierSnapshot(booking.userId, new Date(), db);

  // Cashback, capped per order so one large order is not a windfall, and stated in
  // rand in the reason because "0.5% of 24300" is not something anyone can check.
  if (config.cashbackRate > 0 && totalCents > 0) {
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
      ruleId: REWARD_RULES_VERSION,
      detail: { tier: snapshot.tier, rate: config.cashbackRate, multiplier: snapshot.cashbackMultiplier },
    }, tx);
    if (granted) result.cashbackCents = amount;
  }

  if (config.welcomeCents > 0) {
    const previous = await db.booking.count({
      where: {
        userId: booking.userId, status: "COMPLETED", paymentStatus: "PAID",
        id: { not: booking.id }, createdAt: { lt: new Date() },
      },
    });
    if (previous === 0) {
      const granted = await grantReward({
        userId: booking.userId,
        amountCents: config.welcomeCents,
        kind: "WELCOME",
        reason: `${rand(config.welcomeCents)} welcome credit for your first completed order`,
        // One per account, ever — not one per order that happens to look like a first.
        reference: `welcome:${booking.userId}`,
        bookingId: booking.id,
      }, tx);
      if (granted) result.welcomeCents = config.welcomeCents;
    }
  }

  if (config.missionCents > 0) {
    for (const row of await missionsEarned(booking.userId, db)) {
      if (!row.complete) continue;
      const granted = await grantReward({
        userId: booking.userId,
        amountCents: config.missionCents,
        kind: "MISSION",
        reason: `${rand(config.missionCents)} for "${row.mission.title}"`,
        reference: `mission:${row.mission.id}:${booking.userId}`,
        bookingId: booking.id,
        detail: { missionId: row.mission.id, terms: row.mission.terms },
      }, tx);
      if (granted) {
        result.missionCents += config.missionCents;
        result.missionsCompleted.push(row.mission.id);
      }
    }
  }

  // A referral only starts its hold once the friend has actually received an order.
  const referral = await qualifyReferral(booking.userId, booking.id, new Date(), tx);
  result.referralQualified = Boolean(referral && !referral.held);

  return result;
}
