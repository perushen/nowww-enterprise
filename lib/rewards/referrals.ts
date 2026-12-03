import type { Prisma } from "@prisma/client";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { rewardsConfig, REWARD_RULES_VERSION } from "@/lib/rewards/config";
import { grantReward, releaseHeldReward } from "@/lib/rewards/ledger";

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
 async function referralVelocity(referrerId: string, now = new Date(), db: Prisma.TransactionClient = prisma) {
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
    select: { id: true, code: true },
  });
  if (already) {
    return already.code === code
      ? { ok: true, referralId: already.id, status: "PENDING" }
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
      select: { id: true, status: true },
    });
    return winner
      ? { ok: true, referralId: winner.id, status: winner.status }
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
export async function qualifyReferral(refereeId: string, bookingId: string, now = new Date(), tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  const config = rewardsConfig();
  if (!config.enabled) return null;

  const referral = await db.referral.findUnique({
    where: { refereeId },
    select: { id: true, referrerId: true, refereeId: true, status: true, heldForReview: true, riskFlags: true },
  });
  if (!referral || referral.status !== "PENDING") return null;

  const velocity = await referralVelocity(referral.referrerId, now, db);
  const overLimit = velocity >= config.referralsPerWindow;
  const flags = [
    ...(((referral.riskFlags as { flags?: string[] } | null)?.flags ?? []) as string[]),
    ...(overLimit ? ["VELOCITY"] : []),
  ];

  await db.referral.update({
    where: { id: referral.id },
    data: {
      status: "QUALIFIED",
      qualifiedBookingId: bookingId,
      qualifiedAt: now,
      heldForReview: referral.heldForReview || overLimit,
      riskFlags: flags.length ? { flags, velocity } : undefined,
    },
  });

  // Held for review earns nothing until a person decides, and the friend is not
  // shown credit that might never arrive.
  if (referral.heldForReview || overLimit) return { held: true, referralId: referral.id };

  const releaseAt = new Date(now.getTime() + config.referralHoldDays * 86_400_000);
  const when = releaseAt.toLocaleDateString("en-ZA", { day: "numeric", month: "long" });

  await grantReward({
    userId: referral.referrerId,
    amountCents: config.referrerCents,
    kind: "REFERRAL_REFERRER",
    reason: `Referral credit for introducing a friend. Available from ${when}.`,
    reference: `referral:${referral.id}:referrer`,
    referralId: referral.id,
    bookingId,
    pending: true,
    ruleId: REWARD_RULES_VERSION,
  }, tx);
  await grantReward({
    userId: referral.refereeId,
    amountCents: config.refereeCents,
    kind: "REFERRAL_FRIEND",
    reason: `Welcome credit from your friend's invitation. Available from ${when}.`,
    reference: `referral:${referral.id}:referee`,
    referralId: referral.id,
    bookingId,
    pending: true,
    ruleId: REWARD_RULES_VERSION,
  }, tx);

  return { held: false, referralId: referral.id };
}

/**
 * Release referrals whose hold has run out.
 *
 * Run by the recovery sweep. A referral whose qualifying order was refunded in the
 * meantime is rejected instead, and its held credit is voided — which is the whole
 * point of holding it rather than paying immediately.
 */
export async function releaseMaturedReferrals(now = new Date(), take = 100) {
  const config = rewardsConfig();
  if (!config.enabled) return { released: 0, rejected: 0 };

  const cutoff = new Date(now.getTime() - config.referralHoldDays * 86_400_000);
  const due = await prisma.referral.findMany({
    where: { status: "QUALIFIED", heldForReview: false, qualifiedAt: { lte: cutoff } },
    select: { id: true, qualifiedBookingId: true },
    take,
  });
  if (!due.length) return { released: 0, rejected: 0 };

  let released = 0;
  let rejected = 0;

  for (const referral of due) {
    const booking = referral.qualifiedBookingId
      ? await prisma.booking.findUnique({
          where: { id: referral.qualifiedBookingId },
          select: { status: true, paymentStatus: true },
        })
      : null;

    const stillGood = booking?.status === "COMPLETED" && booking.paymentStatus === "PAID";

    if (!stillGood) {
      await prisma.referral.update({
        where: { id: referral.id },
        data: {
          status: "REJECTED",
          rejectedReason: "The order that qualified this referral was cancelled or refunded.",
        },
      });
      await prisma.rewardEntry.updateMany({
        where: { referralId: referral.id, status: "PENDING" },
        data: { status: "VOIDED", detail: { voidReason: "qualifying order refunded" } },
      });
      rejected++;
      continue;
    }

    await releaseHeldReward(`referral:${referral.id}:referrer`);
    await releaseHeldReward(`referral:${referral.id}:referee`);
    await prisma.referral.update({
      where: { id: referral.id },
      data: { status: "REWARDED", rewardedAt: now },
    });
    released++;
  }

  return { released, rejected };
}

/** An operator's decision on a held referral. Always with a reason. */
export async function decideHeldReferral(input: {
  referralId: string;
  approve: boolean;
  reason: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const config = rewardsConfig();
  const referral = await prisma.referral.findUnique({
    where: { id: input.referralId },
    select: { id: true, referrerId: true, refereeId: true, status: true, heldForReview: true, qualifiedBookingId: true },
  });
  if (!referral || !referral.heldForReview) return null;

  if (!input.approve) {
    await prisma.referral.update({
      where: { id: referral.id },
      data: { status: "REJECTED", heldForReview: false, rejectedReason: input.reason },
    });
    await prisma.rewardEntry.updateMany({
      where: { referralId: referral.id, status: { in: ["PENDING", "POSTED"] }, amountCents: { gt: 0 } },
      data: { status: "VOIDED", detail: { voidReason: input.reason } },
    });
    return { approved: false };
  }

  // Approved by a person, so it pays now rather than waiting out a hold that has
  // already been overtaken by someone actually looking.
  await grantReward({
    userId: referral.referrerId,
    amountCents: config.referrerCents,
    kind: "REFERRAL_REFERRER",
    reason: "Referral credit for introducing a friend, approved by NOWWW support.",
    reference: `referral:${referral.id}:referrer`,
    referralId: referral.id,
    bookingId: referral.qualifiedBookingId,
  });
  await grantReward({
    userId: referral.refereeId,
    amountCents: config.refereeCents,
    kind: "REFERRAL_FRIEND",
    reason: "Welcome credit from your friend's invitation, approved by NOWWW support.",
    reference: `referral:${referral.id}:referee`,
    referralId: referral.id,
    bookingId: referral.qualifiedBookingId,
  });
  await releaseHeldReward(`referral:${referral.id}:referrer`);
  await releaseHeldReward(`referral:${referral.id}:referee`);
  await prisma.referral.update({
    where: { id: referral.id },
    data: { status: "REWARDED", heldForReview: false, rewardedAt: now },
  });
  return { approved: true };
}
