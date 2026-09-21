import { prisma } from "@/lib/prisma";

/**
 * What the platform owes, and what it has already paid.
 *
 * The ledger allocates each booking's money -- a settled booking's entries sum
 * to zero because every cent has an owner, not because anybody has been paid.
 * So "owed" is read from the ledger, "paid" is read from Payout, and the
 * balance is the difference. Nothing here moves money: a Payout row is an
 * operator's record that an EFT went out.
 *
 * TWO THINGS THAT ARE EASY TO GET WRONG, both of which this gets right:
 *
 * Sum by ACCOUNT, never by entryType. A full refund reverses the original
 * entries with the opposite sign but writes them as ADJUSTMENT, keeping the
 * vendorId and driverId. Filtering on entryType: "MERCHANDISE" would therefore
 * count the charge and miss its reversal, and a merchant whose order was
 * refunded would look owed for goods they were paid back for.
 *
 * Signs are from the platform's point of view: money owed out is negative. So
 * what is owed to a merchant is the NEGATED sum of their entries.
 */

export type Owed = {
  /** Everything allocated to this party and not yet paid. */
  owedCents: number;
  /** The part of that which relates to orders still in progress. */
  unsettledCents: number;
  /** owedCents minus unsettledCents: what is safe to pay today. */
  readyCents: number;
  paidCents: number;
  currency: string;
};

/** A booking whose money is allocated but whose service is not finished. */
const IN_PROGRESS = ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED"] as const;

async function allocated(where: { account: "MERCHANT" | "DRIVER"; vendorId?: string; driverId?: string }) {
  const entries = await prisma.ledgerEntry.findMany({
    where: {
      account: where.account,
      ...(where.vendorId ? { vendorId: where.vendorId } : {}),
      ...(where.driverId ? { driverId: where.driverId } : {}),
    },
    select: { amountCents: true, currency: true, booking: { select: { status: true } } },
  });

  let total = 0;
  let unsettled = 0;
  let currency = "zar";
  for (const entry of entries) {
    total += entry.amountCents;
    currency = entry.currency;
    if ((IN_PROGRESS as readonly string[]).includes(entry.booking.status)) unsettled += entry.amountCents;
  }
  // Negated: owed out is negative in the ledger, and a balance is quoted positive.
  return { totalCents: -total, unsettledCents: -unsettled, currency };
}

async function paid(where: { vendorId?: string; driverId?: string }) {
  const rows = await prisma.payout.findMany({
    where: {
      status: "RECORDED",
      ...(where.vendorId ? { vendorId: where.vendorId } : {}),
      ...(where.driverId ? { driverId: where.driverId } : {}),
    },
    select: { amountCents: true },
  });
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

function balance(alloc: { totalCents: number; unsettledCents: number; currency: string }, paidCents: number): Owed {
  const owedCents = alloc.totalCents - paidCents;
  // A merchant cannot be owed a negative amount by an operator reading a screen.
  // If payouts exceed allocations -- an over-payment, or a refund after a payout
  // -- that is a real state and must be visible, not clamped to zero, so it is
  // reported as it is and the caller decides what to say about it.
  return {
    owedCents,
    unsettledCents: alloc.unsettledCents,
    readyCents: owedCents - alloc.unsettledCents,
    paidCents,
    currency: alloc.currency,
  };
}

export async function owedToMerchant(vendorId: string): Promise<Owed> {
  const [alloc, paidCents] = await Promise.all([
    allocated({ account: "MERCHANT", vendorId }),
    paid({ vendorId }),
  ]);
  return balance(alloc, paidCents);
}

export async function owedToDriver(driverId: string): Promise<Owed> {
  const [alloc, paidCents] = await Promise.all([
    allocated({ account: "DRIVER", driverId }),
    paid({ driverId }),
  ]);
  return balance(alloc, paidCents);
}

export type PayoutRecord = {
  recipient: "MERCHANT" | "DRIVER";
  vendorId?: string | null;
  driverId?: string | null;
  amountCents: number;
  currency?: string;
  /** The bank's reference. Also the idempotency key. */
  reference: string;
  recordedById: string;
  paidAt?: Date;
  note?: string;
};

export class PayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayoutError";
  }
}

/**
 * Record that a payment was made.
 *
 * Idempotent on the bank reference, because an operator who submits twice must
 * not reduce what a merchant is owed twice. The second call returns the row the
 * first one wrote rather than refusing, so a retry after a timeout is safe.
 *
 * It does NOT verify that the money left. Nothing in this codebase can. It
 * records that a person says it did, and records who.
 */
export async function recordPayout(input: PayoutRecord) {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new PayoutError("A payout must be a whole number of cents above zero.");
  }
  if (input.recipient === "MERCHANT" && !input.vendorId) throw new PayoutError("A merchant payout needs a merchant.");
  if (input.recipient === "DRIVER" && !input.driverId) throw new PayoutError("A General payout needs a General.");
  if (!input.reference.trim()) throw new PayoutError("A payout needs the bank reference it was made under.");
  if (!input.recordedById.trim()) throw new PayoutError("A payout must record who entered it.");

  const existing = await prisma.payout.findUnique({ where: { reference: input.reference.trim() } });
  if (existing) return existing;

  return prisma.payout.create({
    data: {
      recipient: input.recipient,
      vendorId: input.recipient === "MERCHANT" ? input.vendorId! : null,
      driverId: input.recipient === "DRIVER" ? input.driverId! : null,
      amountCents: input.amountCents,
      currency: input.currency ?? "zar",
      reference: input.reference.trim(),
      recordedById: input.recordedById,
      paidAt: input.paidAt ?? new Date(),
      note: input.note ?? null,
    },
  });
}

/**
 * Mark a recorded payout as not having happened.
 *
 * Kept as a status rather than a delete: a payout that bounced is a thing that
 * occurred, and an operator looking at a merchant's history needs to see it.
 */
export async function reversePayout(reference: string, note?: string) {
  const updated = await prisma.payout.updateMany({
    where: { reference, status: "RECORDED" },
    data: { status: "REVERSED", note: note ?? null },
  });
  return updated.count > 0;
}
