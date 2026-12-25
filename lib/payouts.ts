import { classifyStoredPayment } from "@/lib/payment-provenance";
import {paymentRefundProvenanceSelect,refundProvenance} from "@/lib/payment-refund-provenance";
import { randomUUID } from "node:crypto";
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
  /** Handed to the bank and not yet resolved. Still owed, but not payable again. */
  inFlightCents: number;
  /** owedCents minus what is unsettled and what is already moving. */
  readyCents: number;
  paidCents: number;
  currency: string;
  /** Recorded allocations whose provenance is missing or conflicting, not money cleared to pay. */
  reviewAllocationCents: number;
  reviewBookingCount: number;
  sandboxAllocationCents: number;
  requiresReconciliation: boolean;
};

/**
 * A booking whose money is allocated but is not the merchant's to take yet.
 *
 * The four in-progress states are obvious: the service has not been delivered.
 *
 * CANCELLED is here for a less obvious reason, and leaving it out was a bug
 * that made cancelling an order INCREASE what was payable. Allocations are
 * posted when money arrives, not when the service completes, so a paid order
 * that is then cancelled still carries the merchant's goods value. The reversal
 * is only posted when a refund actually PROCESSES -- so between the
 * cancellation and the refund clearing, the platform offered the merchant money
 * it was at that moment trying to return to the customer. Measured before this
 * changed: an order in progress reported R0 ready, and cancelling it reported
 * R150 ready.
 *
 * Both cancellation paths request a refund whenever the booking is PAID, so
 * there is no case where a cancelled paid order legitimately owes a merchant.
 * Once the refund clears, the reversal nets these entries to zero and the
 * amount held here becomes zero on its own -- so this holds money only while a
 * refund is genuinely outstanding, which is exactly when it must be held.
 */
const NOT_YET_PAYABLE = ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "CANCELLED"] as const;

/**
 * Whether a booking's money was never real: a demo settlement, a Paystack test
 * key, or an order quoted in test mode.
 *
 * Its ledger entries balance like any other booking's, so without this a
 * test-mode order that completed was reported as money the platform owed a
 * merchant or a General -- and the payout screen would offer to send real
 * money for it.
 *
 * Conflicting mode evidence is not permission to treat the order as live.
 * Use classifyStoredPayment for a positive clearance decision.
 */
export function paidInTestMode(booking:Parameters<typeof classifyStoredPayment>[0]):boolean {
  const verdict=classifyStoredPayment(booking);
  return verdict.kind==="SANDBOX"||verdict.reason==="TEST_AND_LIVE_MARKERS";
}

async function allocated(where: { account: "MERCHANT" | "DRIVER"; vendorId?: string; driverId?: string }) {
  const entries = await prisma.ledgerEntry.findMany({
    where: {
      account: where.account,
      ...(where.vendorId ? { vendorId: where.vendorId } : {}),
      ...(where.driverId ? { driverId: where.driverId } : {}),
    },
    select: {
      amountCents: true, currency: true,
      booking: {
        select: {
          ...paymentRefundProvenanceSelect,
        },
      },
    },
  });

  // Group reversals by booking/account so a refunded booking is not payable
  // even when only part of its historical ledger was reversed.
  const groups=new Map<string,{booking:typeof entries[number]["booking"];sum:number;badCurrency:boolean}>();
  for(const [index,entry] of entries.entries()){
    const key=entry.booking?.id||`unverified:${index}`;
    const group=groups.get(key)??{booking:entry.booking,sum:0,badCurrency:false};
    group.badCurrency ||= typeof entry.currency!=="string"||entry.currency.toLowerCase()!=="zar"||!Number.isSafeInteger(entry.amountCents);
    if(Number.isSafeInteger(entry.amountCents))group.sum+=entry.amountCents;
    group.badCurrency ||= !Number.isSafeInteger(group.sum);
    groups.set(key,group);
  }
  let total=0,unsettled=0,review=0,sandbox=0,reviewBookingCount=0;
  for(const group of groups.values()){
    const verdict=classifyStoredPayment(group.booking);
    if(verdict.kind==="SANDBOX"&&!group.badCurrency){sandbox+=group.sum;continue;}
    if(group.badCurrency||verdict.kind!=="LIVE_VERIFIED"||refundProvenance(group.booking)==="REVIEW_REQUIRED"||(group.booking?.paymentStatus==="REFUNDED"&&group.sum!==0)){
      review+=group.sum;reviewBookingCount++;continue;
    }
    total+=group.sum;
    if(group.booking?.paymentStatus!=="PAID"||(NOT_YET_PAYABLE as readonly string[]).includes(group.booking.status))unsettled+=group.sum;
  }
  // Observed review and test allocations are not declared either owed or paid.
  // An unresolved group freezes this party's whole ready balance, including
  // valid groups: old payouts/reversals cannot safely be attributed yet.
  return {totalCents:-total,unsettledCents:-unsettled,currency:"zar",
    reviewAllocationCents:-review||0,reviewBookingCount,sandboxAllocationCents:-sandbox||0,
    requiresReconciliation:reviewBookingCount>0};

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

/**
 * Money handed to the bank whose outcome is unknown.
 *
 * Deliberately separate from paid. A PENDING transfer must not count as paid --
 * it may bounce -- and must not count as payable either, or an operator refreshing
 * the screen sends the same money twice. It is the one state where double-paying
 * is easy, so it has its own number on the screen.
 */
async function inFlight(where: { vendorId?: string; driverId?: string }) {
  const rows = await prisma.payout.findMany({
    where: {
      status: "PENDING",
      ...(where.vendorId ? { vendorId: where.vendorId } : {}),
      ...(where.driverId ? { driverId: where.driverId } : {}),
    },
    select: { amountCents: true },
  });
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

function balance(
  alloc: { totalCents: number; unsettledCents: number; currency: string;reviewAllocationCents:number;reviewBookingCount:number;sandboxAllocationCents:number;requiresReconciliation:boolean },
  paidCents: number,
  inFlightCents = 0,
): Owed {
  const owedCents = alloc.totalCents - paidCents;
  // A merchant cannot be owed a negative amount by an operator reading a screen.
  // If payouts exceed allocations -- an over-payment, or a refund after a payout
  // -- that is a real state and must be visible, not clamped to zero, so it is
  // reported as it is and the caller decides what to say about it.
  return {
    owedCents,
    unsettledCents: alloc.unsettledCents,
    inFlightCents,
    readyCents: alloc.requiresReconciliation?Math.min(0,owedCents - alloc.unsettledCents - inFlightCents):owedCents - alloc.unsettledCents - inFlightCents,
    reviewAllocationCents:alloc.reviewAllocationCents,reviewBookingCount:alloc.reviewBookingCount,sandboxAllocationCents:alloc.sandboxAllocationCents,requiresReconciliation:alloc.requiresReconciliation,
    paidCents,
    currency: alloc.currency,
  };
}

export async function owedToMerchant(vendorId: string): Promise<Owed> {
  const [alloc, paidCents, movingCents] = await Promise.all([
    allocated({ account: "MERCHANT", vendorId }),
    paid({ vendorId }),
    inFlight({ vendorId }),
  ]);
  return balance(alloc, paidCents, movingCents);
}

export async function owedToDriver(driverId: string): Promise<Owed> {
  const [alloc, paidCents, movingCents] = await Promise.all([
    allocated({ account: "DRIVER", driverId }),
    paid({ driverId }),
    inFlight({ driverId }),
  ]);
  return balance(alloc, paidCents, movingCents);
}

 type PayoutRecord = {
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
  if (input.recipient === "DRIVER" && !input.driverId) throw new PayoutError("An Admiral payout needs an Admiral.");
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
    // PENDING as well as RECORDED, and that is the important half: a transfer
    // the provider never resolves is not payable again, so without this a
    // merchant's money could be frozen with nothing able to release it. An
    // already REVERSED row is left alone, so a second attempt is inert.
    where: { reference, status: { in: ["RECORDED", "PENDING"] } },
    // Cleared with the same write that settles it, so the party is payable
    // again the instant this row stops being in flight.
    data: { status: "REVERSED", note: note ?? null, inFlightKey: null },
  });
  return updated.count > 0;
}

/**
 * The bank account a party is paid into, as the provider holds it.
 *
 * Returns the display facts only. There is no account number to return: this
 * platform never stored one. See the comment on PayoutRecipient in the schema.
 */
export async function payoutRecipientFor(where: { vendorId?: string; driverId?: string }) {
  if (!where.vendorId && !where.driverId) return null;
  return prisma.payoutRecipient.findFirst({
    where: where.vendorId ? { vendorId: where.vendorId } : { driverId: where.driverId },
    select: {
      id: true, recipientCode: true, bankName: true, last4: true,
      accountName: true, currency: true, updatedAt: true,
    },
  });
}

/**
 * Remember the provider's code for a bank account.
 *
 * One row per party, replaced in place. No history is lost: every Payout keeps
 * the recipientCode it actually went to, so a payment made to a previous account
 * still says which account that was.
 */
export async function rememberRecipient(input: {
  recipient: "MERCHANT" | "DRIVER";
  vendorId?: string | null;
  driverId?: string | null;
  recipientCode: string;
  bankName: string;
  last4: string;
  accountName: string;
  currency?: string;
  createdById: string;
}) {
  if (input.recipient === "MERCHANT" && !input.vendorId) throw new PayoutError("A merchant account needs a merchant.");
  if (input.recipient === "DRIVER" && !input.driverId) throw new PayoutError("An Admiral's account needs an Admiral.");

  const key = input.recipient === "MERCHANT" ? { vendorId: input.vendorId! } : { driverId: input.driverId! };
  const data = {
    recipient: input.recipient,
    vendorId: input.recipient === "MERCHANT" ? input.vendorId! : null,
    driverId: input.recipient === "DRIVER" ? input.driverId! : null,
    recipientCode: input.recipientCode,
    bankName: input.bankName,
    last4: input.last4,
    accountName: input.accountName,
    currency: input.currency ?? "ZAR",
    createdById: input.createdById,
  };
  return prisma.payoutRecipient.upsert({ where: key, update: data, create: data });
}

/**
 * The local record of a transfer, written BEFORE the transfer is asked for.
 *
 * The order is the whole point. A transfer initiated with no local row is money
 * that left the account with nothing in this system pointing at it, and the only
 * way to find it again is a human reading the provider's dashboard. So the row
 * exists first, as PENDING, and its id is what the provider reference is built
 * from -- which also makes the provider refuse a duplicate, so a retry after a
 * timeout cannot pay twice.
 *
 * PENDING is not paid and is not payable again. `owedToMerchant` reports it
 * separately for exactly that reason.
 */
const ALREADY_IN_FLIGHT =
  "A payment to this account is already in progress. Wait for it to clear before sending another.";

/**
 * Prisma's unique-constraint error, without importing its error classes.
 *
 * `instanceof PrismaClientKnownRequestError` needs the generated client, which
 * the route tests deliberately do not load -- they stub `prisma` wholesale. So
 * this reads the two fields the error carries, which is also what makes it
 * testable: a stub can raise the same shape.
 */
function isUniqueViolation(err: unknown, field: string): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; meta?: { target?: unknown } };
  if (e.code !== "P2002") return false;
  const target = e.meta?.target;
  if (Array.isArray(target)) return target.some((t) => String(t).includes(field));
  return target === undefined || String(target).includes(field);
}

export async function beginTransferPayout(input: {
  recipient: "MERCHANT" | "DRIVER";
  vendorId?: string | null;
  driverId?: string | null;
  amountCents: number;
  currency?: string;
  recipientCode: string;
  recordedById: string;
  note?: string;
}) {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new PayoutError("A payout must be a whole number of cents above zero.");
  }
  if (input.recipient === "MERCHANT" && !input.vendorId) throw new PayoutError("A merchant payout needs a merchant.");
  if (input.recipient === "DRIVER" && !input.driverId) throw new PayoutError("An Admiral payout needs an Admiral.");
  if (!input.recordedById.trim()) throw new PayoutError("A payout must record who entered it.");
  if (!input.recipientCode.trim()) throw new PayoutError("A transfer needs the account it is going to.");

  // One at a time per party. Two transfers in flight to the same merchant is the
  // shape of an accidental double payment, and refusing is cheap.
  //
  // This read is the friendly half: it answers the common case without raising.
  // It is NOT what makes the rule true. Between this and the create below there
  // is a window in which a double-clicked Pay button, or two operators on the
  // same merchant, both read "none in flight" and both write -- and because
  // each row gets its own reference, the provider's de-duplication never sees
  // it either. The unique `inFlightKey` set on the create is the enforcement;
  // the database refuses the second write however close together they arrive.
  const moving = await prisma.payout.findFirst({
    where: {
      status: "PENDING",
      ...(input.vendorId ? { vendorId: input.vendorId } : {}),
      ...(input.driverId ? { driverId: input.driverId } : {}),
    },
    select: { id: true, reference: true, amountCents: true },
  });
  if (moving) throw new PayoutError(ALREADY_IN_FLIGHT);

  try {
    return await prisma.payout.create({
      data: {
        inFlightKey: input.recipient === "MERCHANT" ? `vendor:${input.vendorId}` : `driver:${input.driverId}`,
        recipient: input.recipient,
        vendorId: input.recipient === "MERCHANT" ? input.vendorId! : null,
        driverId: input.recipient === "DRIVER" ? input.driverId! : null,
        amountCents: input.amountCents,
        currency: input.currency ?? "zar",
        reference: transferReference(),
        status: "PENDING",
        rail: "PAYSTACK_TRANSFER",
        recipientCode: input.recipientCode,
        recordedById: input.recordedById,
        paidAt: new Date(),
        note: input.note ?? null,
      },
    });
  } catch (err) {
    // P2002 on inFlightKey is the race arriving: another request won, and its
    // payout is in flight. Same refusal the read above gives, so the caller
    // cannot tell which path refused -- only that it did.
    if (isUniqueViolation(err, "inFlightKey")) throw new PayoutError(ALREADY_IN_FLIGHT);
    throw err;
  }
}

/**
 * The provider reference for one payout.
 *
 * Generated once, when the PENDING row is written, and never again for that row:
 * a retry re-reads the row and reuses its reference, and the provider refuses a
 * duplicate. So the reference is the idempotency key on both sides without
 * needing to encode anything -- it is unique and the column is unique, which is
 * all a webhook needs to find the payout it is about.
 *
 * Prefixed so a person reading a bank statement or the provider's dashboard can
 * tell what it is.
 */
 function transferReference() {
  return `nowww-payout-${randomUUID()}`;
}

/**
 * Keep the provider's handle for a transfer that has not finished.
 *
 * Written separately from settling, because a transfer can be accepted and still
 * be going nowhere -- an account with Transfers OTP on answers "otp" and waits
 * for a pin. Storing the code only on settlement, which is what this did at
 * first, left exactly those rows with nothing to reconcile against the
 * provider's dashboard and nothing to finish them with.
 *
 * Only ever touches a PENDING row, so a late call cannot relabel a settled one.
 */
export async function recordTransferCode(reference: string, transferCode: string) {
  if (!transferCode.trim()) return { count: 0 };
  return prisma.payout.updateMany({
    where: { reference: reference.trim(), status: "PENDING" },
    data: { transferCode: transferCode.trim() },
  });
}

/**
 * Record what the provider says became of a transfer.
 *
 * Only ever moves a PENDING row, and only to a settled state. A webhook that
 * arrives twice, or after an operator has already reversed the payout by hand,
 * changes nothing -- which is what makes it safe to accept the same event from
 * both a webhook and a verification call.
 */
export async function settleTransferPayout(input: {
  reference: string;
  status: "PENDING" | "RECORDED" | "REVERSED";
  transferCode?: string | null;
  note?: string | null;
}) {
  if (input.status === "PENDING") return { count: 0 };
  return prisma.payout.updateMany({
    where: { reference: input.reference.trim(), status: "PENDING" },
    data: {
      status: input.status,
      // The row is no longer in flight, so it no longer holds the party's slot.
      inFlightKey: null,
      ...(input.transferCode ? { transferCode: input.transferCode } : {}),
      ...(input.note ? { note: input.note } : {}),
      ...(input.status === "RECORDED" ? { paidAt: new Date() } : {}),
    },
  });
}
