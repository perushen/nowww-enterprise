import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { hasStripe } from "@/lib/env";
import { chatConfig, pilotConfig, dispatchExhausted, merchantOverdue } from "@/lib/pilot-config";
import { expireLapsedOffers, openWave } from "@/lib/dispatch-offers";
import { recordBookingEvent } from "@/lib/booking-events";
import { postFullRefundReversal } from "@/lib/ledger";
import { notifyCustomer, createNotification } from "@/lib/notifications";
import { flushDeliveries } from "@/lib/push/queue";

/**
 * The scheduled sweep.
 *
 * Serverless request handlers end when the response is sent, so anything that
 * has to happen *later* — an offer lapsing, a wave widening, a refund that did
 * not go through — needs something to come back and look. This is that.
 *
 * Every step is idempotent: running the sweep twice in the same minute, or
 * twice concurrently, must not double-refund, double-cancel or double-offer.
 */

export type SweepResult = {
  offersExpired: number;
  wavesOpened: number;
  dispatchFailures: number;
  merchantTimeouts: number;
  refundsRetried: number;
  refundsRecovered: number;
  pushSent: number;
  pushFailed: number;
  pushAbandoned: number;
  chatClosed: number;
  chatDeleted: number;
  rewardsReversed: number;
  errors: string[];
};

/** Bookings that are paid, ready and still waiting for someone to take them. */
async function awaitingDispatch(take = 50) {
  return prisma.booking.findMany({
    where: {
      status: "PENDING",
      paymentStatus: "PAID",
      dispatchReady: true,
      driverId: null,
      fulfillment: "delivery",
    },
    orderBy: { createdAt: "asc" },
    take,
    select: {
      id: true, userId: true, type: true, total: true, totalCents: true,
      dispatchOpenedAt: true, dispatchWave: true, stripePaymentIntentId: true,
      paymentStatus: true,
    },
  });
}

/**
 * Give up on a booking nobody will take, and give the money back.
 *
 * Cancelling without refunding would be worse than leaving it stuck, so the
 * refund is attempted first and the cancellation is recorded either way — an
 * operator needs to see a failed refund, not a silently abandoned order.
 */
async function failDispatch(booking: {
  id: string; userId: string; stripePaymentIntentId: string | null;
}) {
  const cancelled = await prisma.booking.updateMany({
    where: { id: booking.id, status: "PENDING", driverId: null },
    data: { status: "CANCELLED", dispatchReady: false, lifecycleUpdatedAt: new Date() },
  });
  if (!cancelled.count) return false;

  await recordBookingEvent({
    bookingId: booking.id,
    event: "CANCELLED",
    actorType: "SYSTEM",
    previousState: "PENDING",
    nextState: "CANCELLED",
    metadata: { reason: "no driver accepted within the dispatch window" },
  });

  await notifyCustomer({
    userId: booking.userId,
    bookingId: booking.id,
    href: "/orders",
    title: "We could not find a General",
    body: "Nobody was available for your request, so it has been cancelled and your payment is being returned.",
    type: "DISPATCH_FAILED",
  });

  await requestRefund(booking.id, booking.stripePaymentIntentId, "dispatch failure");
  return true;
}

/**
 * Ask the provider for a refund, idempotently.
 *
 * The idempotency key is derived from the booking, so a retry asks about the
 * same refund rather than creating a second one.
 */
export async function requestRefund(
  bookingId: string,
  paymentIntentId: string | null,
  reason: string,
) {
  await recordBookingEvent({
    bookingId, event: "REFUND_REQUESTED", actorType: "SYSTEM", metadata: { reason },
  });

  const booking = await prisma.booking.findUnique({where:{id:bookingId}});
  if (booking?.paymentProvider === "paystack") {
    try {
      const { requestPaystackRefund } = await import("@/lib/paystack-payments");
      return await requestPaystackRefund(bookingId);
    } catch {
      await recordBookingEvent({bookingId,event:"REFUND_FAILED",actorType:"SYSTEM",metadata:{provider:"paystack",reason:"Refund not yet verified; recovery will reconcile the same request."}});
      return false;
    }
  }
  if (!paymentIntentId || !hasStripe()) {
    await recordBookingEvent({
      bookingId, event: "REFUND_FAILED", actorType: "SYSTEM",
      metadata: { reason: paymentIntentId ? "payment provider unavailable" : "no payment reference" },
    });
    return false;
  }

  try {
    const refund = await getStripe().refunds.create(
      { payment_intent: paymentIntentId },
      { idempotencyKey: `recovery:${bookingId}` },
    );
    if (refund.status !== "succeeded") {
      await recordBookingEvent({
        bookingId, event: "REFUND_FAILED", actorType: "PROVIDER", actorId: refund.id,
        metadata: { providerStatus: refund.status || "pending" },
      });
      return false;
    }
    await prisma.booking.updateMany({
      where: { id: bookingId, paymentStatus: "PAID" },
      data: { paymentStatus: "REFUNDED" },
    });
    try {
      await postFullRefundReversal(bookingId, `Refund after ${reason}`);
    } catch (e) {
      console.error("[recovery.refund.ledger]", e);
    }
    await recordBookingEvent({
      bookingId, event: "REFUND_SUCCEEDED", actorType: "PROVIDER", actorId: refund.id,
      previousState: "PAID", nextState: "REFUNDED",
    });
    return true;
  } catch (e) {
    await recordBookingEvent({
      bookingId, event: "REFUND_FAILED", actorType: "SYSTEM",
      metadata: { error: e instanceof Error ? e.message : "refund request failed" },
    });
    return false;
  }
}

/**
 * Retry refunds that were asked for but never confirmed.
 *
 * A refund that failed once and was never looked at again is money the customer
 * did not get back. Stripe's idempotency key makes the retry safe.
 */
async function retryStuckRefunds(take = 20) {
  const candidates = await prisma.booking.findMany({
    where: {
      status: "CANCELLED",
      paymentStatus: "PAID",
      events: { some: { event: "REFUND_REQUESTED" } },
      NOT: { events: { some: { event: "REFUND_SUCCEEDED" } } },
    },
    orderBy: { lifecycleUpdatedAt: "asc" },
    take,
    select: { id: true, stripePaymentIntentId: true },
  });

  let recovered = 0;
  for (const booking of candidates) {
    if (await requestRefund(booking.id, booking.stripePaymentIntentId, "refund retry")) recovered++;
  }
  return { retried: candidates.length, recovered };
}

/** Paid orders a merchant has not started preparing inside its window. */
async function flagMerchantTimeouts(take = 50) {
  const config = pilotConfig();
  const overdue = await prisma.booking.findMany({
    where: {
      paymentStatus: "PAID",
      merchantStatus: "PENDING",
      status: { notIn: ["CANCELLED", "COMPLETED"] },
      vendorId: { not: null },
      paidAt: { not: null },
    },
    orderBy: { paidAt: "asc" },
    take,
    select: {
      id: true, userId: true, vendorId: true, paidAt: true,
      events: { where: { event: "MERCHANT_PREPARING" }, select: { id: true }, take: 1 },
    },
  });

  let flagged = 0;
  for (const booking of overdue) {
    if (!merchantOverdue(booking.paidAt, Date.now(), config)) continue;
    // The escalation is recorded once. A repeated sweep must not re-alert.
    const alreadyFlagged = await prisma.bookingEvent.findFirst({
      where: { bookingId: booking.id, event: "REFUND_REQUESTED", metadata: { path: ["reason"], equals: "merchant timeout" } },
      select: { id: true },
    });
    if (alreadyFlagged) continue;

    const vendor = booking.vendorId
      ? await prisma.vendor.findUnique({ where: { id: booking.vendorId }, select: { userId: true } })
      : null;
    if (vendor) {
      await createNotification({
        userId: vendor.userId,
        title: "Paid order still waiting",
        body: "A customer paid and is waiting for you to start preparing. Open your merchant portal now.",
        type: "MERCHANT_OVERDUE",
        data: { bookingId: booking.id, href: "/merchant" },
      });
    }
    // Deliberately not auto-cancelled: whether to cancel a paid order a merchant
    // has gone quiet on is an operational judgement, not something a cron job
    // should make. It is surfaced to the operator instead.
    await recordBookingEvent({
      bookingId: booking.id,
      event: "REFUND_REQUESTED",
      actorType: "SYSTEM",
      metadata: { reason: "merchant timeout", escalated: true, waitedSeconds: config.merchantResponseSeconds },
    });
    flagged++;
  }
  return flagged;
}

/** Run everything. Safe to call repeatedly. */
/**
 * Close finished conversations, and delete the ones that have been closed long
 * enough.
 *
 * A conversation is personal data about two identifiable people. Keeping it
 * forever because deleting is harder is not a policy, so this is the thing that
 * makes `NOWWW_CHAT_RETENTION_DAYS` mean something. Deleting a conversation
 * takes its messages with it; the booking's own audit trail is untouched and
 * remains the record that the delivery happened.
 *
 * Both halves are bounded per tick and both are idempotent: closing a closed
 * conversation matches nothing, and a deleted one cannot be deleted twice.
 */
export async function closeAndPruneChat(now = new Date()) {
  const config = chatConfig();
  const finishedBefore = new Date(now.getTime() - config.supportWindowMinutes * 60_000);

  let closed = 0;
  for (const [status, reason] of [
    ["COMPLETED", "The booking was completed and the support window has passed."],
    ["CANCELLED", "The booking was cancelled and the support window has passed."],
  ] as const) {
    const result = await prisma.conversation.updateMany({
      where: {
        status: "OPEN",
        booking: { status, lifecycleUpdatedAt: { lte: finishedBefore } },
      },
      data: { status: "CLOSED", closedAt: now, closeReason: reason },
    });
    closed += result.count;
  }

  // Deleted by id rather than by a bare `deleteMany` on a date, so the number
  // removed in one tick is bounded and visible rather than however many
  // happened to qualify.
  const deleteBefore = new Date(now.getTime() - config.retentionDays * 86_400_000);
  const stale = await prisma.conversation.findMany({
    where: {
      status: "CLOSED",
      closedAt: { lte: deleteBefore },
      // Never delete a conversation an operator is still working on. The case
      // carries the reported words either way, but someone settling a dispute
      // should be able to read what was said around them.
      reports: { none: { case: { status: { notIn: ["RESOLVED", "CLOSED"] } } } },
    },
    orderBy: { closedAt: "asc" },
    take: 200,
    select: { id: true },
  });
  const deleted = stale.length
    ? await prisma.conversation.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } })
    : { count: 0 };

  return { closed, deleted: deleted.count };
}

/**
 * Reconcile credit against refunds.
 *
 * Every refund path already returns credit as it goes. This exists because
 * "already" is a claim about code that will be changed by people who have not
 * read it: a refund written next year that misses the hook shows up here
 * instead of quietly leaving someone holding credit for an order they were
 * paid back for. Finding nothing is the expected result.
 */
export async function reconcileRefundedRewards(take = 50) {
  const refunded = await prisma.booking.findMany({
    where: {
      paymentStatus: "REFUNDED",
      rewardEntries: { some: { amountCents: { gt: 0 }, reversedAt: null } },
    },
    orderBy: { lifecycleUpdatedAt: "asc" },
    take,
    select: { id: true },
  });

  let reversed = 0;
  for (const booking of refunded) {
    const { reverseBookingRewards } = await import("@/lib/rewards");
    reversed += await reverseBookingRewards(booking.id, "Credit returned on a refunded order");
  }
  return reversed;
}

export async function runRecoverySweep(): Promise<SweepResult> {
  const config = pilotConfig();
  const result: SweepResult = {
    offersExpired: 0, wavesOpened: 0, dispatchFailures: 0,
    merchantTimeouts: 0, refundsRetried: 0, refundsRecovered: 0,
    pushSent: 0, pushFailed: 0, pushAbandoned: 0,
    chatClosed: 0, chatDeleted: 0, rewardsReversed: 0, errors: [],
  };

  try {
    result.offersExpired = await expireLapsedOffers();
  } catch (e) {
    result.errors.push(`expireOffers: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    for (const booking of await awaitingDispatch()) {
      // Out of budget: stop pretending a driver is coming.
      if (dispatchExhausted(booking.dispatchOpenedAt, Date.now(), config)) {
        if (await failDispatch(booking)) result.dispatchFailures++;
        continue;
      }
      const wave = await openWave(booking.id, config);
      if (wave.offered > 0) result.wavesOpened++;
    }
  } catch (e) {
    result.errors.push(`dispatch: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    result.merchantTimeouts = await flagMerchantTimeouts();
  } catch (e) {
    result.errors.push(`merchantTimeouts: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    const refunds = await retryStuckRefunds();
    result.refundsRetried = refunds.retried;
    result.refundsRecovered = refunds.recovered;
  } catch (e) {
    result.errors.push(`refunds: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    result.rewardsReversed = await reconcileRefundedRewards();
  } catch (e) {
    result.errors.push(`rewards: ${e instanceof Error ? e.message : "failed"}`);
  }

  // Before push, so a conversation that closed in this tick is not announced
  // to someone who can no longer reply to it.
  try {
    const chat = await closeAndPruneChat();
    result.chatClosed = chat.closed;
    result.chatDeleted = chat.deleted;
  } catch (e) {
    result.errors.push(`chat: ${e instanceof Error ? e.message : "failed"}`);
  }

  // Push last: everything above may have produced notifications, and sending
  // them in the same pass means a lapsed offer or a refund reaches the device
  // within one tick rather than waiting for the next.
  try {
    const push = await flushDeliveries();
    result.pushSent = push.sent;
    result.pushFailed = push.failed;
    result.pushAbandoned = push.abandoned + push.deviceGone;
  } catch (e) {
    result.errors.push(`push: ${e instanceof Error ? e.message : "failed"}`);
  }

  return result;
}
