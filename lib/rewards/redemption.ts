import { knownTestPayment,isTestPaymentStatus } from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { rewardsConfig } from "@/lib/rewards/config";
import { redeemableCeiling, releaseReservation, reserveCredit } from "@/lib/rewards/ledger";

/**
 * Applying credit to an order.
 *
 * The rule that keeps this honest: the order's value never changes. The merchant is
 * paid in full for the goods, the immutable order lines still add up to what the
 * customer agreed to, and the platform funds the part that credit covers. A
 * discount that quietly shrinks the order total is a discount the merchant pays
 * for without having agreed to it.
 *
 * So credit reduces the **amount due** and nothing else.
 */

/**
 * The smallest card charge worth attempting.
 *
 * Payment providers reject trivially small amounts, so credit is capped to leave
 * at least this much on the card. Without it, a nearly-free order would fail at
 * the provider with an error the customer cannot act on.
 */
 const MIN_CARD_CHARGE_CENTS = 500;

/** What the provider should charge: the order less the credit covering it. */
export function amountDueCents(booking: { totalCents: number | null; total: number; creditAppliedCents?: number }) {
  const total = booking.totalCents ?? Math.round(booking.total * 100);
  const credit = Math.max(0, booking.creditAppliedCents ?? 0);
  return Math.max(0, total - credit);
}

/** The most credit this order can take, given the cap and the provider floor. */
export function creditCeilingFor(totalCents: number, config = rewardsConfig()) {
  const byPolicy = redeemableCeiling(totalCents, config);
  const byProvider = Math.max(0, totalCents - MIN_CARD_CHARGE_CENTS);
  return Math.min(byPolicy, byProvider);
}

 type ApplyOutcome =
  | { ok: true; creditAppliedCents: number; amountDueCents: number }
  | { ok: false; reason: string; status: number };

/**
 * Commit credit to an unpaid order.
 *
 * Refused outright once anything has been charged: changing what is owed after a
 * provider session exists is how a customer ends up paying an amount nobody can
 * reconcile. Also refused on a proposal listing, where no real money moves and a
 * discount would be theatre.
 */
export async function applyCreditToBooking(input: {
  bookingId: string;
  userId: string;
  requestedCents: number;
}): Promise<ApplyOutcome> {
  const config = rewardsConfig();
  if (!config.enabled) return { ok: false, reason: "Rewards are not running.", status: 409 };

  const requested=input.requestedCents;
  if (!Number.isSafeInteger(requested) || requested <= 0) {
    return { ok: false, reason: "Choose how much credit to use.", status: 400 };
  }

  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      id: true, userId: true, status: true, paymentStatus: true, total: true,
      totalCents: true, creditAppliedCents: true, vendorId: true,
      stripeSessionId: true, paymentProvider: true, aiAgentLog:true,
      vendor: { select: { proposalOnly: true, businessName: true } },
    },
  });
  // Not "forbidden": confirming the order exists is itself a leak.
  if (!booking || booking.userId !== input.userId) {
    return { ok: false, reason: "Order not found", status: 404 };
  }
  if(knownTestPayment(booking))return {ok:false,reason:"Reward credit is not available for test payments.",status:409};
  if (["CANCELLED", "COMPLETED"].includes(booking.status) || booking.paymentStatus === "REFUNDED") {
    return { ok: false, reason: "This order is closed.", status: 409 };
  }
  if (booking.paymentStatus === "PAID") {
    return { ok: false, reason: "This order is already paid.", status: 409 };
  }
  if (booking.stripeSessionId || booking.paymentProvider) {
    return {
      ok: false,
      reason: "Checkout has already started for this order. Cancel it and start again to use credit.",
      status: 409,
    };
  }
  if (booking.vendor?.proposalOnly) {
    return {
      ok: false,
      reason: `${booking.vendor.businessName} is a pilot store, so no payment is taken and credit cannot be used.`,
      status: 409,
    };
  }
  if (booking.creditAppliedCents > 0) {
    return {
      ok: false,
      reason: "Credit is already applied to this order.",
      status: 409,
    };
  }

  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  const ceiling = creditCeilingFor(totalCents, config);
  if (ceiling <= 0) {
    return {
      ok: false,
      reason: `This order is too small to use credit on. At least R${(MIN_CARD_CHARGE_CENTS / 100).toFixed(2)} has to be paid normally.`,
      status: 409,
    };
  }

  /**
   * The reservation and the order's claim on it are one transaction.
   *
   * They used to be two writes: reserve, then conditionally set
   * creditAppliedCents, and on losing that update release "the reservation" --
   * which released every reservation on the booking. A double-tapped apply made
   * both requests reserve the same rows; the loser's release voided the
   * winner's, and the order kept its discount with nothing reserved to fund it.
   * Now a request that loses the order update rolls back only its own entries,
   * and there is nothing to release.
   *
   * Conditional on the state that was read, so a checkout that started in the
   * meantime wins and nothing is reserved.
   */
  const reserved = await reserveCredit({
    userId: input.userId,
    bookingId: booking.id,
    requestedCents: Math.min(requested, ceiling),
    orderTotalCents: totalCents,
    claim: async (tx, amountCents) => {
      const updated = await tx.booking.updateMany({
        where: {
          id: booking.id,
          userId: input.userId,
          paymentStatus: { in: ["UNPAID", "FAILED"] },
          creditAppliedCents: 0,
          stripeSessionId:null,paymentProvider:null,status:booking.status,totalCents:booking.totalCents,total:booking.total,
        },
        data: { creditAppliedCents: amountCents },
      });
      return updated.count > 0;
    },
  });
  if (!reserved.ok) return { ok: false, reason: reserved.reason, status: 409 };

  const applied = reserved.reservation.amountCents;

  await recordBookingEvent({
    bookingId: booking.id,
    event: "CREDIT_APPLIED",
    actorType: "CUSTOMER",
    actorId: input.userId,
    metadata: { creditAppliedCents: applied, totalCents, amountDueCents: totalCents - applied },
  });

  return { ok: true, creditAppliedCents: applied, amountDueCents: totalCents - applied };
}

/** Take the credit back off an unpaid order, at the customer's request. */
export async function removeCreditFromBooking(input: { bookingId: string; userId: string }): Promise<ApplyOutcome> {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      id: true, userId: true, paymentStatus: true, status: true, total: true,
      totalCents: true, creditAppliedCents: true, stripeSessionId: true, paymentProvider: true, aiAgentLog:true,
    },
  });
  if (!booking || booking.userId !== input.userId) return { ok: false, reason: "Order not found", status: 404 };
  if(isTestPaymentStatus(booking.paymentStatus))return {ok:false,reason:"Reward credit is not available for test payments.",status:409};
  if (booking.paymentStatus === "PAID") return { ok: false, reason: "This order is already paid.", status: 409 };
  /**
   * Refused once a provider session exists, for the same reason applying is.
   *
   * The session was opened for the amount due *with* the credit. Taking the credit
   * back off would leave the customer paying one amount while the platform expects
   * another, and settlement would then refuse the payment as a mismatch — correct,
   * but it strands a real payment in the operator queue.
   *
   * The conditional write below already happens to block this, because both
   * providers move the booking to PENDING when they open a session. That is
   * incidental, and it answers with "this order changed" rather than the truth.
   * Stated explicitly here so it survives someone relaxing that filter.
   */
  if (booking.stripeSessionId || booking.paymentProvider) {
    return {
      ok: false,
      reason: "Checkout has already started for this order. Cancel it and start again to change the credit.",
      status: 409,
    };
  }
  if (!booking.creditAppliedCents) return { ok: false, reason: "No credit is applied to this order.", status: 409 };

  /**
   * Clearing the order and voiding its reservation are one transaction.
   *
   * As two writes, an apply landing between them (a double tap on the toggle)
   * reserved fresh entries that the void then swept up with the old ones: the
   * order carried the new discount with nothing reserved behind it. Together,
   * the apply's serializable claim on the same booking row either commits
   * before this (and both are cleared) or is aborted and retried after it.
   */
  const cleared = await prisma.$transaction(async (tx) => {
    const updated = await tx.booking.updateMany({
      where:{id:booking.id,userId:input.userId,paymentStatus:{in:["UNPAID","FAILED"]},status:booking.status,
        stripeSessionId:null,paymentProvider:null,creditAppliedCents:booking.creditAppliedCents},
      data: { creditAppliedCents: 0 },
    });
    if (!updated.count) return false;
    await releaseReservation(booking.id, "Customer removed the credit", tx);
    return true;
  });
  if (!cleared) return { ok: false, reason: "This order changed. Refresh and try again.", status: 409 };

  await recordBookingEvent({
    bookingId: booking.id,
    event: "CREDIT_RELEASED",
    actorType: "CUSTOMER",
    actorId: input.userId,
    metadata: { reason: "removed by customer" },
  });

  const totalCents = booking.totalCents ?? Math.round(booking.total * 100);
  return { ok: true, creditAppliedCents: 0, amountDueCents: totalCents };
}
