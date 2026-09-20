import { prisma } from "@/lib/prisma";

/**
 * Service credit, kept as a ledger rather than as a points balance.
 *
 * What this deliberately does not do is as important as what it does.
 *
 * There is no balance column anywhere. A balance is the sum of the entries that
 * are still live, so a mistake is corrected by posting an entry that anyone can
 * read, and a person can be shown where every cent came from. A points total
 * that only the platform can explain is not a reward, it is a promise.
 *
 * Earning is a flat percentage of what was actually paid, capped per booking
 * and per day. There is no bonus for spending more, no streak that lapses, no
 * countdown, and nothing a driver can earn by driving faster or longer. Those
 * mechanics work — that is the problem with them.
 *
 * Credit expires, and the expiry is shown next to the credit rather than buried
 * in terms. A reversal carries the same expiry as the entry it reverses, so
 * credit that had already lapsed cannot be taken away twice.
 */

/**
 * An empty variable means unset, not zero.
 *
 * `.env.example` lists every key with an empty value, and `Number("")` is 0.
 * Zero is a meaningful setting here — it turns earning off — so without this an
 * ordinary deployment that copied the example file would silently run a rewards
 * scheme that awards nothing, and look configured while doing it. Only an
 * explicit "0" turns it off.
 */
function set(raw: string | undefined) {
  return typeof raw === "string" && raw.trim() !== "";
}

function rate(raw: string | undefined, fallback: number) {
  if (!set(raw)) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 0.5) return fallback;
  return value;
}

function cents(raw: string | undefined, fallback: number, max = 1_000_000) {
  if (!set(raw)) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > max) return fallback;
  return value;
}

function days(raw: string | undefined, fallback: number) {
  if (!set(raw)) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 3650) return fallback;
  return value;
}

export type RewardConfig = {
  /** Share of a completed booking returned as credit. 0 turns earning off. */
  earnRate: number;
  /** Most credit one booking can earn, however large the booking. */
  maxPerBookingCents: number;
  /** Most credit one account can earn in a day. A velocity check, not a target. */
  dailyCapCents: number;
  /** How long earned credit lasts. */
  expiryDays: number;
};

export function rewardConfig(): RewardConfig {
  return {
    earnRate: rate(process.env.NOWWW_REWARD_EARN_RATE, 0.02),
    maxPerBookingCents: cents(process.env.NOWWW_REWARD_MAX_PER_BOOKING_CENTS, 5_000),
    dailyCapCents: cents(process.env.NOWWW_REWARD_DAILY_CAP_CENTS, 10_000),
    expiryDays: days(process.env.NOWWW_REWARD_EXPIRY_DAYS, 180),
  };
}

/** Plain English, for the person earning it rather than for a lawyer. */
export function rewardTerms(config = rewardConfig()) {
  if (config.earnRate <= 0) return "Credit is not being earned at the moment.";
  return [
    `Completed orders earn ${(config.earnRate * 100).toFixed(1).replace(/\.0$/, "")}% back as nowww credit`,
    `up to R${(config.maxPerBookingCents / 100).toFixed(0)} per order and R${(config.dailyCapCents / 100).toFixed(0)} a day.`,
    `Credit lasts ${config.expiryDays} days and is returned if the order is refunded.`,
  ].join(", ").replace(", up to", " — up to");
}

/** Credit that has not expired. A reversal expires with what it reversed. */
function liveWhere(userId: string, now: Date) {
  return {
    userId,
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}

/** What this person can actually spend right now, in minor units. */
export async function rewardBalanceCents(userId: string, now = new Date()) {
  const entries = await prisma.rewardEntry.findMany({
    where: liveWhere(userId, now),
    select: { amountCents: true },
  });
  // Clamped at zero: a negative balance would be a bug, and showing someone a
  // debt they never agreed to is worse than showing nothing.
  return Math.max(0, entries.reduce((sum, entry) => sum + entry.amountCents, 0));
}

export type RewardStatement = {
  balanceCents: number;
  currency: string;
  expiringSoonCents: number;
  terms: string;
  entries: Array<{
    kind: string;
    amountCents: number;
    detail: string;
    createdAt: Date;
    expiresAt: Date | null;
    reversedAt: Date | null;
  }>;
};

/**
 * Everything a person is entitled to know about their credit.
 *
 * Includes reversed and expired entries: the question "where did my credit go?"
 * has to be answerable, and an entry that quietly disappears from a statement
 * is how a rewards scheme loses the only thing it has.
 */
export async function rewardStatement(userId: string, take = 50, now = new Date()): Promise<RewardStatement> {
  const [entries, balanceCents, expiring] = await Promise.all([
    prisma.rewardEntry.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: Math.min(200, Math.max(1, take)),
      select: {
        kind: true, amountCents: true, detail: true,
        createdAt: true, expiresAt: true, reversedAt: true,
      },
    }),
    rewardBalanceCents(userId, now),
    prisma.rewardEntry.findMany({
      where: {
        userId,
        amountCents: { gt: 0 },
        expiresAt: { gt: now, lte: new Date(now.getTime() + 30 * 86_400_000) },
      },
      select: { amountCents: true },
    }),
  ]);

  return {
    balanceCents,
    currency: "zar",
    expiringSoonCents: Math.min(balanceCents, expiring.reduce((sum, e) => sum + e.amountCents, 0)),
    terms: rewardTerms(),
    entries,
  };
}

/** Credit earned by this account today, for the velocity check. */
async function earnedToday(userId: string, now: Date) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const entries = await prisma.rewardEntry.findMany({
    where: { userId, amountCents: { gt: 0 }, createdAt: { gte: midnight } },
    select: { amountCents: true },
  });
  return entries.reduce((sum, entry) => sum + entry.amountCents, 0);
}

/**
 * Award credit for a booking that was completed and paid for.
 *
 * Called after the money ledger has settled, and safe to call again: the
 * reference is the booking, so a retry, a duplicate webhook or a second sweep
 * awards nothing further.
 */
export async function awardForCompletedBooking(bookingId: string, now = new Date()) {
  const config = rewardConfig();
  if (config.earnRate <= 0) return 0;

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, userId: true, status: true, paymentStatus: true,
      total: true, totalCents: true, currency: true,
    },
  });
  // Only a delivered, paid, unrefunded booking earns anything.
  if (!booking || booking.status !== "COMPLETED" || booking.paymentStatus !== "PAID") return 0;

  const paidCents = booking.totalCents ?? Math.round(booking.total * 100);
  if (!Number.isSafeInteger(paidCents) || paidCents <= 0) return 0;

  const uncapped = Math.round(paidCents * config.earnRate);
  const perBooking = Math.min(uncapped, config.maxPerBookingCents);
  // A day's worth of credit is a ceiling on what one account can earn, whatever
  // pattern of orders produced it.
  const remainingToday = Math.max(0, config.dailyCapCents - await earnedToday(booking.userId, now));
  const amountCents = Math.min(perBooking, remainingToday);
  if (amountCents <= 0) return 0;

  try {
    await prisma.rewardEntry.create({
      data: {
        userId: booking.userId,
        bookingId: booking.id,
        kind: "ORDER_CREDIT",
        amountCents,
        currency: booking.currency,
        reference: `${booking.id}:reward:earn`,
        detail: `Credit for completing order ${booking.id.slice(0, 8)}`,
        expiresAt: new Date(now.getTime() + config.expiryDays * 86_400_000),
      },
    });
    return amountCents;
  } catch (err) {
    // Already awarded. The unique reference is the guard, not this check.
    if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") return 0;
    throw err;
  }
}

/**
 * Take back the credit a refunded booking earned.
 *
 * The reversal carries the original's expiry, so credit that had already lapsed
 * is not subtracted from a balance it had already left. Spent credit is not
 * clawed back beyond what is left: a person who earned R20, spent it, and then
 * had the order refunded is not pushed into a debt they never agreed to — the
 * reversal is capped at the balance, and the shortfall is an operator's
 * decision rather than an automatic one.
 */
export async function reverseBookingRewards(bookingId: string, detail?: string, now = new Date()) {
  const earned = await prisma.rewardEntry.findMany({
    where: { bookingId, amountCents: { gt: 0 }, reversedAt: null },
    select: { id: true, userId: true, amountCents: true, currency: true, reference: true, expiresAt: true },
  });
  if (!earned.length) return 0;

  let reversed = 0;
  for (const entry of earned) {
    const balance = await rewardBalanceCents(entry.userId, now);
    const amount = Math.min(entry.amountCents, balance);
    try {
      if (amount > 0) {
        await prisma.rewardEntry.create({
          data: {
            userId: entry.userId,
            bookingId,
            kind: "REVERSAL",
            amountCents: -amount,
            currency: entry.currency,
            reference: `${entry.reference}:reversal`,
            detail: detail || "Credit returned because the order was refunded",
            expiresAt: entry.expiresAt,
          },
        });
        reversed += amount;
      }
      await prisma.rewardEntry.update({
        where: { id: entry.id },
        data: { reversedAt: now },
      });
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") continue;
      throw err;
    }
  }
  return reversed;
}
