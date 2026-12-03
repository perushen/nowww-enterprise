import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { rewardsConfig, REWARD_RULES_VERSION } from "@/lib/rewards/config";
import type { Prisma, RewardKind } from "@prisma/client";

/**
 * The reward ledger.
 *
 * A grant is a **lot**: a positive entry carrying its own expiry. Spending writes
 * negative entries that name the lot they draw down, so a lot's remaining value
 * is derived from its own history and cannot drift from a stored counter.
 *
 * That shape is what makes the awkward cases correct rather than approximate:
 *
 * - A lot that expires removes only what is left of it, because what was spent is
 *   already recorded against it.
 * - A refund takes back only what remains of the credit it granted, and records
 *   the shortfall for an operator instead of pushing a customer into debt.
 * - Credit closest to expiring is spent first, which is the version that is
 *   better for the customer rather than better for the platform.
 */

 type LotView = {
  id: string;
  kind: RewardKind;
  reason: string;
  ruleId: string | null;
  grantedCents: number;
  remainingCents: number;
  expiresAt: Date | null;
  createdAt: Date;
};

 type RewardBalance = {
  /** Spendable right now, in minor units. */
  availableCents: number;
  /** Earned but not yet spendable, such as a referral inside its hold. */
  pendingCents: number;
  /** Committed to an order that has not been paid for yet. */
  reservedCents: number;
  currency: string;
  lots: LotView[];
};

const CURRENCY = "zar";

/** Grants that are still alive: posted, positive, and not past their date. */
function liveLotWhere(userId: string, now: Date): Prisma.RewardEntryWhereInput {
  return {
    userId,
    status: "POSTED",
    lotId: null,
    amountCents: { gt: 0 },
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}

/**
 * What this person has, and where each part of it came from.
 *
 * One query for the lots and one for everything drawn against them, rather than a
 * query per lot: an inbox-style screen should not fan out.
 */
export async function rewardBalance(userId: string, now = new Date()): Promise<RewardBalance> {
  const [grants, pending] = await Promise.all([
    prisma.rewardEntry.findMany({
      where: liveLotWhere(userId, now),
      orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, kind: true, reason: true, ruleId: true,
        amountCents: true, expiresAt: true, createdAt: true,
      },
    }),
    prisma.rewardEntry.findMany({
      where: { userId, status: "PENDING", amountCents: { gt: 0 } },
      select: { amountCents: true },
    }),
  ]);

  const consumers = grants.length
    ? await prisma.rewardEntry.findMany({
        where: {
          lotId: { in: grants.map((g) => g.id) },
          status: { in: ["POSTED", "RESERVED"] },
        },
        select: { lotId: true, amountCents: true, status: true },
      })
    : [];

  let availableCents = 0;
  let reservedCents = 0;

  const lots: LotView[] = grants.map((grant) => {
    const drawn = consumers.filter((c) => c.lotId === grant.id);
    const spent = drawn.reduce((sum, c) => sum + c.amountCents, 0);
    // Clamped at zero: a lot can never lend the balance a negative amount, and a
    // clawback that could not be fully taken back is recorded, not carried.
    const remaining = Math.max(0, grant.amountCents + spent);
    availableCents += remaining;
    reservedCents += drawn
      .filter((c) => c.status === "RESERVED")
      .reduce((sum, c) => sum - c.amountCents, 0);
    return {
      id: grant.id,
      kind: grant.kind,
      reason: grant.reason,
      ruleId: grant.ruleId,
      grantedCents: grant.amountCents,
      remainingCents: remaining,
      expiresAt: grant.expiresAt,
      createdAt: grant.createdAt,
    };
  });

  return {
    availableCents,
    pendingCents: pending.reduce((sum, row) => sum + row.amountCents, 0),
    reservedCents,
    currency: CURRENCY,
    lots: lots.filter((lot) => lot.remainingCents > 0),
  };
}

 type GrantInput = {
  userId: string;
  amountCents: number;
  kind: RewardKind;
  /** Shown to the customer, so it reads as a sentence and not a code. */
  reason: string;
  /** One grant per cause. A retried handler writes nothing the second time. */
  reference: string;
  ruleId?: string | null;
  bookingId?: string | null;
  referralId?: string | null;
  vendorId?: string | null;
  /** True for credit that is earned but held, such as a referral in its window. */
  pending?: boolean;
  /** Overrides the configured expiry. Null means it never expires. */
  expiresAt?: Date | null;
  detail?: Prisma.InputJsonValue;
};

/**
 * Grant credit.
 *
 * Idempotent by `reference`: the unique index is the guarantee, not a prior read,
 * so two concurrent handlers cannot both pay. Returns null when rewards are off
 * or the amount rounds to nothing — a no-op rather than a zero-value entry
 * cluttering someone's history.
 */
export async function grantReward(input: GrantInput, tx?: Prisma.TransactionClient) {
  const config = rewardsConfig();
  if (!config.enabled) return null;

  const amount = Math.floor(input.amountCents);
  if (amount <= 0) return null;

  const expiresAt =
    input.expiresAt === null
      ? null
      : (input.expiresAt ?? new Date(Date.now() + config.expiryDays * 86_400_000));

  try {
    const data: Prisma.RewardEntryUncheckedCreateInput = {
        userId: input.userId,
        amountCents: amount,
        currency: CURRENCY,
        kind: input.kind,
        status: input.pending ? "PENDING" : "POSTED",
        reason: input.reason,
        ruleId: input.ruleId ?? REWARD_RULES_VERSION,
        reference: input.reference,
        expiresAt,
        bookingId: input.bookingId ?? null,
        referralId: input.referralId ?? null,
        vendorId: input.vendorId ?? null,
        detail: input.detail,
    };
    if (tx) {
      // A caught unique violation aborts a Postgres transaction. ON CONFLICT
      // instead makes a repeated grant harmless while keeping the tx usable.
      const inserted = await tx.rewardEntry.createMany({ data: [{ id: randomUUID(), ...data }], skipDuplicates: true });
      return inserted.count ? tx.rewardEntry.findUnique({ where: { reference: input.reference } }) : null;
    }
    return await prisma.rewardEntry.create({ data });
  } catch (err) {
    const duplicate = typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
    // Already granted for this cause. That is the desired end state.
    if (duplicate) return null;
    throw err;
  }
}

/** Release a held grant once its hold has run, e.g. a referral past its window. */
export async function releaseHeldReward(reference: string) {
  const result = await prisma.rewardEntry.updateMany({
    where: { reference, status: "PENDING" },
    data: { status: "POSTED" },
  });
  return result.count > 0;
}

 type Reservation = {
  groupReference: string;
  amountCents: number;
  lots: { lotId: string; amountCents: number }[];
};

/** The most of this order that credit is allowed to cover. */
export function redeemableCeiling(orderTotalCents: number, config = rewardsConfig()) {
  return Math.floor((orderTotalCents * config.maxRedeemPercent) / 100);
}

/**
 * Why a reservation was not made, for a caller that needs to tell them apart.
 *
 * - `NOT_ENOUGH`: the balance does not cover it (or rewards are off / the cap is zero).
 * - `CLAIM_REFUSED`: the caller's claim on the order matched nothing -- the order
 *   changed, or credit was already applied by a concurrent request -- so nothing
 *   was reserved.
 * - `BUSY`: concurrent requests kept colliding and the bounded retries ran out.
 *   Nothing was reserved; trying again is safe.
 */
export type ReserveFailureCode = "NOT_ENOUGH" | "CLAIM_REFUSED" | "BUSY";

/**
 * Write the reservation's effect on the order, inside the reservation's own
 * transaction. Returns false when the order is no longer in a state that may
 * take credit; the whole reservation is then rolled back.
 */
type ReservationClaim = (tx: Prisma.TransactionClient, amountCents: number) => Promise<boolean>;

/** Thrown inside the transaction purely to roll it back. Never escapes reserveCredit. */
class ReservationRolledBack extends Error {
  constructor(readonly code: "CLAIM_REFUSED") {
    super(code);
    this.name = "ReservationRolledBack";
  }
}

/** How many times a serializable reservation is attempted before answering "busy". */
const RESERVE_ATTEMPTS = 4;

/**
 * Postgres refused the transaction because a concurrent one touched the same
 * rows (40001) or the two deadlocked (40P01).
 *
 * It arrives in two shapes. A statement inside the transaction fails as Prisma's
 * P2034 with the driver's cause under `meta`; a failure at COMMIT (Postgres's
 * read/write-dependency check often fires only there) escapes as the adapter's
 * bare `DriverAdapterError` with the cause directly on it. Both are retryable.
 */
export function isSerializationFailure(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  type Cause = { originalCode?: unknown; kind?: unknown };
  const e = err as { code?: unknown; cause?: Cause; meta?: { driverAdapterError?: { cause?: Cause } } };
  if (e.code === "P2034") return true;
  return [e.meta?.driverAdapterError?.cause, e.cause].some(
    (cause) =>
      !!cause && typeof cause === "object" &&
      (cause.originalCode === "40001" || cause.originalCode === "40P01" || cause.kind === "TransactionWriteConflict"),
  );
}

/**
 * Commit credit to an order without spending it yet.
 *
 * Reserved entries count against the balance from the moment they are written, so
 * the same credit cannot be promised to two orders. The whole walk happens inside
 * a serializable transaction: at read-committed, two checkouts reading the same
 * lots would both believe there was enough. When two collide, Postgres aborts one;
 * it is retried a bounded number of times with a fresh snapshot, and if it still
 * cannot get through the caller is told to try again (`BUSY`) rather than handed a
 * raw database error.
 *
 * `claim` is how an order takes the credit. It runs in the same transaction, after
 * the entries are written, so the order's `creditAppliedCents` and its RESERVED
 * entries are committed together or not at all. Without it the two were separate
 * writes: a double-tapped "apply" let both requests reserve, one lost the order
 * update, and its clean-up voided the reservation the winner was relying on --
 * leaving a discounted order with nothing reserved to pay for the discount.
 *
 * Soonest-expiring lot first, because spending the credit that is about to die is
 * the version that favours the customer.
 */
export async function reserveCredit(input: {
  userId: string;
  bookingId: string;
  requestedCents: number;
  orderTotalCents: number;
  claim?: ReservationClaim;
}): Promise<
  | { ok: true; reservation: Reservation }
  | { ok: false; reason: string; availableCents: number; code: ReserveFailureCode }
> {
  const config = rewardsConfig();
  if (!config.enabled) return { ok: false, reason: "Rewards are not running.", availableCents: 0, code: "NOT_ENOUGH" };

  const ceiling = redeemableCeiling(input.orderTotalCents, config);
  const wanted = Math.min(Math.floor(input.requestedCents), ceiling);
  if (wanted <= 0) {
    return {
      ok: false,
      reason: `Credit can cover up to ${config.maxRedeemPercent}% of an order.`,
      availableCents: 0,
      code: "NOT_ENOUGH",
    };
  }

  for (let attempt = 1; ; attempt++) {
    try {
      return await reserveOnce(input, wanted);
    } catch (err) {
      if (err instanceof ReservationRolledBack) {
        return {
          ok: false,
          reason: "This order changed. Refresh and try again.",
          availableCents: 0,
          code: err.code,
        };
      }
      if (!isSerializationFailure(err)) throw err;
      if (attempt >= RESERVE_ATTEMPTS) {
        return {
          ok: false,
          reason: "Your credit is being used by another request. Try again in a moment.",
          availableCents: 0,
          code: "BUSY",
        };
      }
      // Jittered, so two colliding requests do not collide again in lockstep.
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt + Math.floor(Math.random() * 25)));
    }
  }
}

async function reserveOnce(
  input: { userId: string; bookingId: string; claim?: ReservationClaim },
  wanted: number,
) {
  return await prisma.$transaction(
    async (tx) => {
      const now = new Date();
      const grants = await tx.rewardEntry.findMany({
        where: liveLotWhere(input.userId, now),
        orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
        select: { id: true, amountCents: true },
      });
      const consumers = grants.length
        ? await tx.rewardEntry.findMany({
            where: { lotId: { in: grants.map((g) => g.id) }, status: { in: ["POSTED", "RESERVED"] } },
            select: { lotId: true, amountCents: true },
          })
        : [];

      const remaining = grants.map((grant) => ({
        id: grant.id,
        left: Math.max(
          0,
          grant.amountCents +
            consumers.filter((c) => c.lotId === grant.id).reduce((sum, c) => sum + c.amountCents, 0),
        ),
      }));
      const available = remaining.reduce((sum, lot) => sum + lot.left, 0);

      if (available < wanted) {
        return { ok: false as const, reason: "Not enough credit.", availableCents: available, code: "NOT_ENOUGH" as const };
      }

      const groupReference = `redeem:${input.bookingId}`;
      const taken: { lotId: string; amountCents: number }[] = [];
      let outstanding = wanted;

      for (const lot of remaining) {
        if (outstanding <= 0) break;
        if (lot.left <= 0) continue;
        const take = Math.min(lot.left, outstanding);
        outstanding -= take;
        taken.push({ lotId: lot.id, amountCents: take });
      }

      /**
       * Without a claim, one reservation per lot per booking: the unique reference
       * makes a retry write nothing. With a claim, the claim is the guard against
       * double-reserving (it only matches an order with no credit on it), and the
       * reference must instead be NEW for each application -- otherwise credit
       * that was applied, taken off (its rows VOIDED) and applied again collides
       * with the voided rows, writes nothing, and the order is discounted with
       * nothing reserved behind it.
       */
      let suffix = "";
      if (input.claim) {
        const earlier = await tx.rewardEntry.findMany({
          where: { bookingId: input.bookingId, kind: "REDEMPTION", amountCents: { lt: 0 } },
          select: { id: true },
        });
        if (earlier.length) suffix = `:r${earlier.length}`;
      }

      const written = await tx.rewardEntry.createMany({
        data: taken.map((entry) => ({
          userId: input.userId,
          amountCents: -entry.amountCents,
          currency: CURRENCY,
          kind: "REDEMPTION" as const,
          status: "RESERVED" as const,
          lotId: entry.lotId,
          reason: "Credit applied to your order",
          ruleId: REWARD_RULES_VERSION,
          reference: `${groupReference}:${entry.lotId}${suffix}`,
          bookingId: input.bookingId,
        })),
        skipDuplicates: true,
      });

      if (input.claim) {
        // Every entry the order is about to rely on must actually exist.
        if (written.count !== taken.length) throw new ReservationRolledBack("CLAIM_REFUSED");
        if (!(await input.claim(tx, wanted))) throw new ReservationRolledBack("CLAIM_REFUSED");
      }

      return {
        ok: true as const,
        reservation: { groupReference, amountCents: wanted, lots: taken },
      };
    },
    // The thing that makes two concurrent checkouts safe.
    { isolationLevel: "Serializable" },
  );
}

/** The money actually moved: the reservation becomes a spend. */
export async function commitReservation(bookingId: string, db: Prisma.TransactionClient = prisma) {
  const result = await db.rewardEntry.updateMany({
    where: { bookingId, kind: "REDEMPTION", status: "RESERVED" },
    data: { status: "POSTED" },
  });
  return result.count;
}

/**
 * The order never happened, so the credit goes back.
 *
 * Voids EVERY reservation on the booking, so it must only run where the
 * booking's own claim on the credit is being cleared too -- ideally in the same
 * transaction (`db`), so nothing can reserve in between.
 */
export async function releaseReservation(
  bookingId: string,
  reason = "Order was not paid for",
  db: Pick<Prisma.TransactionClient, "rewardEntry"> = prisma,
) {
  const result = await db.rewardEntry.updateMany({
    where: { bookingId, kind: "REDEMPTION", status: "RESERVED" },
    data: { status: "VOIDED", detail: { voidReason: reason } },
  });
  return result.count;
}

async function createRewardReturn(data: Prisma.RewardEntryUncheckedCreateInput, tx?: Prisma.TransactionClient) {
  if (tx) {
    const created = await tx.rewardEntry.createMany({ data: [{ id: randomUUID(), ...data }], skipDuplicates: true });
    return created.count > 0;
  }
  try { await prisma.rewardEntry.create({ data }); return true; }
  catch (err) { if ((err as { code?: string })?.code === "P2002") return false; throw err; }
}

/**
 * Credit spent on an order that was then refunded goes back to the customer.
 *
 * Returned to the original lots, so the expiry someone was promised is the expiry
 * they get back. A lot that has expired in the meantime cannot be revived, so that
 * portion is granted fresh with a new window and a reason saying why — losing
 * credit because the platform refunded an order would be the platform's mistake
 * costing the customer.
 */
export async function refundRedeemedCredit(bookingId: string, now = new Date(), tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  const spent = await db.rewardEntry.findMany({
    where: { bookingId, kind: "REDEMPTION", status: "POSTED", amountCents: { lt: 0 } },
    select: { id: true, userId: true, amountCents: true, lotId: true, reference: true },
  });
  if (!spent.length) return 0;

  let returned = 0;
  for (const entry of spent) {
    const lot = entry.lotId
      ? await db.rewardEntry.findUnique({
          where: { id: entry.lotId },
          select: { expiresAt: true, status: true, reason: true },
        })
      : null;

    const lotIsAlive =
      lot && lot.status === "POSTED" && (!lot.expiresAt || lot.expiresAt.getTime() > now.getTime());
    const amount = -entry.amountCents;

    const created = await createRewardReturn({
          userId: entry.userId,
          amountCents: amount,
          currency: CURRENCY,
          kind: lotIsAlive ? "REDEMPTION" : "SERVICE_RECOVERY",
          status: "POSTED",
          // Returned to its own lot where that lot still exists; otherwise it is a
          // new lot, because a dead lot cannot hold anything.
          lotId: lotIsAlive ? entry.lotId : null,
          reason: lotIsAlive
            ? "Credit returned after your order was refunded"
            : "Credit returned after your order was refunded. The original reward had expired, so this is a new one.",
          ruleId: REWARD_RULES_VERSION,
          reference: `${entry.reference}:refund`,
          expiresAt: lotIsAlive
            ? null
            : new Date(now.getTime() + rewardsConfig().expiryDays * 86_400_000),
          bookingId,
      }, tx);
    if (created) returned += amount;
  }
  return returned;
}

/**
 * Take back credit that was earned on an order which was then refunded.
 *
 * Only what is left of it. If it has already been spent, the shortfall is recorded
 * for an operator rather than shown to a customer as a debt: chasing someone for
 * R7.50 of cashback on an order the platform refunded is not worth the
 * relationship, and pretending the books balance would be worse.
 */
export async function clawbackEarnedCredit(bookingId: string, tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  const grants = await db.rewardEntry.findMany({
    where: {
      bookingId,
      amountCents: { gt: 0 },
      status: { in: ["POSTED", "PENDING"] },
      kind: { in: ["ORDER_CASHBACK", "MISSION", "STREAK", "WELCOME"] },
    },
    select: { id: true, userId: true, amountCents: true, reference: true, status: true },
  });
  if (!grants.length) return { clawedBackCents: 0, shortfallCents: 0 };

  let clawedBackCents = 0;
  let shortfallCents = 0;

  for (const grant of grants) {
    // A grant that was never released has nothing to claw back — voiding it is
    // enough, and it never counted towards a balance.
    if (grant.status === "PENDING") {
      await db.rewardEntry.update({
        where: { id: grant.id },
        data: { status: "VOIDED", detail: { voidReason: "The order that earned it was refunded" } },
      });
      continue;
    }

    const drawn = await db.rewardEntry.findMany({
      where: { lotId: grant.id, status: { in: ["POSTED", "RESERVED"] } },
      select: { amountCents: true },
    });
    const left = Math.max(0, grant.amountCents + drawn.reduce((sum, d) => sum + d.amountCents, 0));
    const shortfall = grant.amountCents - left;

    if (left > 0) {
      const created = await createRewardReturn({
            userId: grant.userId,
            amountCents: -left,
            currency: CURRENCY,
            kind: "CLAWBACK",
            status: "POSTED",
            lotId: grant.id,
            reason: "Reward removed because the order it came from was refunded",
            ruleId: REWARD_RULES_VERSION,
            reference: `${grant.reference}:clawback`,
            bookingId,
            detail: shortfall > 0 ? { shortfallCents: shortfall } : undefined,
      }, tx);
      if (created) clawedBackCents += left;
    }
    shortfallCents += shortfall;
  }

  return { clawedBackCents, shortfallCents };
}

/**
 * Retire lots whose date has passed.
 *
 * The balance already excludes them, so this changes no number. What it does is
 * make the state readable: a customer's history should say a reward expired, and
 * an operator should not have to compute which ones did.
 */
export async function expireLots(now = new Date(), take = 200) {
  const due = await prisma.rewardEntry.findMany({
    where: { status: "POSTED", lotId: null, amountCents: { gt: 0 }, expiresAt: { lt: now } },
    select: { id: true },
    take,
  });
  if (!due.length) return 0;

  const result = await prisma.rewardEntry.updateMany({
    where: { id: { in: due.map((row) => row.id) }, status: "POSTED" },
    data: { status: "VOIDED", detail: { voidReason: "expired" } },
  });
  return result.count;
}

/** Everything that happened, newest first, for the customer's own screen. */
export async function rewardHistory(userId: string, take = 50) {
  return prisma.rewardEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true, amountCents: true, kind: true, status: true, reason: true,
      expiresAt: true, createdAt: true, bookingId: true,
    },
  });
}
