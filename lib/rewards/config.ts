/**
 * What rewards are worth, and the rules they are granted under.
 *
 * Every value here is a commercial decision that has **not** been approved, so
 * every one of them defaults to nothing and the whole mechanism defaults to off.
 * A rewards system that gives money away because a default was left in place is
 * a rewards system that spends the founder's money without being asked.
 *
 * Turning it on is therefore deliberate: `NOWWW_REWARDS_ENABLED=true`, plus the
 * amounts. With it off, earning is a no-op that writes nothing, redemption is
 * refused, and the rewards screen says plainly that it is not running — rather
 * than showing an empty balance that looks like a bug.
 *
 * The rule ids are versioned and written onto every entry, so changing a rate
 * later cannot rewrite what someone was already promised.
 */

function wholeNumber(raw: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > max) return fallback;
  return Math.floor(value);
}

function rate(raw: string | undefined, fallback: number) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return fallback;
  return value;
}

export const REWARD_RULES_VERSION = "nowww-rewards-2026-09-20";

export type RewardsConfig = {
  enabled: boolean;
  /** Credit on a first completed order. Zero means no welcome credit. */
  welcomeCents: number;
  /** Share of a completed order's value returned as credit. */
  cashbackRate: number;
  /** The most any single order can return, so a large order is not a windfall. */
  cashbackMaxCents: number;
  /** Paid to the referrer once the friend's first order is genuinely done. */
  referrerCents: number;
  /** Paid to the friend at the same moment, not at signup. */
  refereeCents: number;
  /** How long after the qualifying order before a referral pays. */
  referralHoldDays: number;
  /** Referrals one account may be paid for in the velocity window. */
  referralsPerWindow: number;
  referralWindowDays: number;
  /** How long granted credit lasts. */
  expiryDays: number;
  /** The most of any one order that credit may cover. */
  maxRedeemPercent: number;
  /** Credit per completed mission. */
  missionCents: number;
};

export function rewardsConfig(): RewardsConfig {
  return {
    enabled: process.env.NOWWW_REWARDS_ENABLED === "true",
    welcomeCents: wholeNumber(process.env.NOWWW_REWARD_WELCOME_CENTS, 0, 100_000),
    cashbackRate: rate(process.env.NOWWW_REWARD_CASHBACK_RATE, 0),
    cashbackMaxCents: wholeNumber(process.env.NOWWW_REWARD_CASHBACK_MAX_CENTS, 2_000, 100_000),
    referrerCents: wholeNumber(process.env.NOWWW_REWARD_REFERRER_CENTS, 0, 100_000),
    refereeCents: wholeNumber(process.env.NOWWW_REWARD_REFEREE_CENTS, 0, 100_000),
    referralHoldDays: wholeNumber(process.env.NOWWW_REFERRAL_HOLD_DAYS, 7, 90),
    referralsPerWindow: wholeNumber(process.env.NOWWW_REFERRALS_PER_WINDOW, 5, 1000),
    referralWindowDays: wholeNumber(process.env.NOWWW_REFERRAL_WINDOW_DAYS, 30, 365),
    expiryDays: wholeNumber(process.env.NOWWW_REWARD_EXPIRY_DAYS, 90, 3650),
    maxRedeemPercent: wholeNumber(process.env.NOWWW_REWARDS_MAX_REDEEM_PERCENT, 50, 100),
    missionCents: wholeNumber(process.env.NOWWW_REWARD_MISSION_CENTS, 0, 100_000),
  };
}

/**
 * Missions.
 *
 * Chosen so that none of them can be completed by spending more. "Order more
 * often" and "spend more per order" are different incentives, and only one of
 * them is something a platform should be pushing at people. Two of these reward
 * trying collection instead of delivery, which is cheaper for everyone and
 * better for the road.
 *
 * There is no timer, no streak-at-risk warning and no countdown. A mission that
 * manufactures urgency is a mission that manipulates.
 */
export type Mission = {
  id: string;
  title: string;
  /** Shown to the customer as the terms. Plain words, no asterisks. */
  terms: string;
  /** How many qualifying orders it takes. */
  target: number;
  /** Which orders count, or null for any completed order. */
  qualifier: "ANY" | "COLLECTION" | "RIDE" | "DISTINCT_SERVICES";
};

export const MISSIONS: Mission[] = [
  {
    id: "first-order",
    title: "Your first NOWWW order",
    terms: "Credit once your first order is completed. One per account.",
    target: 1,
    qualifier: "ANY",
  },
  {
    id: "try-collection",
    title: "Collect an order yourself",
    terms: "Credit the first time you collect an order instead of having it delivered.",
    target: 1,
    qualifier: "COLLECTION",
  },
  {
    id: "both-services",
    title: "Use two different NOWWW services",
    terms: "Credit once you have completed orders in two different services, such as a delivery and a ride.",
    target: 2,
    qualifier: "DISTINCT_SERVICES",
  },
];

/**
 * Tiers, by how often someone orders rather than how much they spend.
 *
 * Deliberately: a ladder that climbs faster when you spend more per order is a
 * ladder that rewards spending more per order. Every tier states the window it
 * was measured over, because a tier with no window is a number nobody can check.
 */
export const TIER_WINDOW_DAYS = 90;

export const TIERS = [
  { id: "bronze", label: "Bronze", minOrders: 0, cashbackMultiplier: 1 },
  { id: "silver", label: "Silver", minOrders: 3, cashbackMultiplier: 1.25 },
  { id: "gold", label: "Gold", minOrders: 10, cashbackMultiplier: 1.5 },
] as const;

export type Tier = (typeof TIERS)[number];

export function tierFor(completedOrders: number): Tier {
  return [...TIERS].reverse().find((tier) => completedOrders >= tier.minOrders) ?? TIERS[0];
}

/** The published terms, as shown on the rewards screen. */
export function publishedTerms(config = rewardsConfig()) {
  const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;
  return {
    version: REWARD_RULES_VERSION,
    enabled: config.enabled,
    lines: config.enabled
      ? [
          config.welcomeCents > 0
            ? `${rand(config.welcomeCents)} credit when your first order is completed.`
            : null,
          config.cashbackRate > 0
            ? `${(config.cashbackRate * 100).toFixed(1)}% of each completed order back as credit, up to ${rand(config.cashbackMaxCents)} per order.`
            : null,
          config.referrerCents > 0 || config.refereeCents > 0
            ? `Refer a friend: ${rand(config.referrerCents)} for you and ${rand(config.refereeCents)} for them, ${config.referralHoldDays} days after their first order is completed.`
            : null,
          `Credit expires ${config.expiryDays} days after it is granted, and the date is shown on every reward.`,
          `Credit can cover up to ${config.maxRedeemPercent}% of an order. The rest is paid normally.`,
          "Credit earned on an order is taken back if that order is refunded.",
        ].filter((line): line is string => Boolean(line))
      : ["Rewards are not running in this pilot. Nothing is being earned yet."],
  };
}
