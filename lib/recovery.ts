import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { hasStripe } from "@/lib/env";
import { pilotConfig, dispatchExhausted, merchantOverdue, chatConfig } from "@/lib/pilot-config";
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
  chatsClosed: number;
  chatsPurged: number;
  rewardLotsExpired: number;
  referralsReleased: number;
  referralsRejected: number;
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
 * Close the threads whose support window has run out.
 *
 * The API already refuses a message past `closesAt`, so this is not what makes
 * the rule true — it is what makes the state visible. A thread that reads OPEN
 * for a week after the order finished is a thread an operator cannot reason
 * about.
 */
async function closeExpiredChats(take = 200) {
  const due = await prisma.conversation.findMany({
    where: { status: "OPEN", closesAt: { lte: new Date() } },
    select: { id: true },
    take,
  });
  if (!due.length) return 0;

  const closed = await prisma.conversation.updateMany({
    where: { id: { in: due.map((row) => row.id) }, status: "OPEN" },
    data: { status: "CLOSED", closedAt: new Date() },
  });
  return closed.count;
}

/**
 * Delete closed threads once their retention period is up.
 *
 * Keeping conversations forever is a liability rather than an asset: they are the
 * most personal thing the platform holds and the least useful to keep. The window
 * is long enough for a dispute and a chargeback, and then they go. Messages go
 * with the thread by cascade, which is why the foreign key was written that way.
 */
async function purgeExpiredChats(take = 100) {
  const cutoff = new Date(Date.now() - chatConfig().retentionDays * 86_400_000);
  const expired = await prisma.conversation.findMany({
    // Only closed threads, so a long-running order is never cut off mid-sentence.
    where: { status: "CLOSED", closedAt: { lt: cutoff } },
    select: { id: true },
    take,
  });
  if (!expired.length) return 0;

  const purged = await prisma.conversation.deleteMany({
    where: { id: { in: expired.map((row) => row.id) }, status: "CLOSED" },
  });
  return purged.count;
}

export async function runRecoverySweep(): Promise<SweepResult> {
  const config = pilotConfig();
  const result: SweepResult = {
    offersExpired: 0, wavesOpened: 0, dispatchFailures: 0,
    merchantTimeouts: 0, refundsRetried: 0, refundsRecovered: 0,
    pushSent: 0, pushFailed: 0, pushAbandoned: 0,
    chatsClosed: 0, chatsPurged: 0,
    rewardLotsExpired: 0, referralsReleased: 0, referralsRejected: 0, errors: [],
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
    result.chatsClosed = await closeExpiredChats();
  } catch (e) {
    result.errors.push(`chatClosure: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    result.chatsPurged = await purgeExpiredChats();
  } catch (e) {
    result.errors.push(`chatRetention: ${e instanceof Error ? e.message : "failed"}`);
  }

  /**
   * Rewards that depend on time passing rather than on anything happening.
   *
   * A referral hold exists so that a refund lands before the credit does, so the
   * release has to be something that comes back and looks — and it re-checks the
   * qualifying order rather than trusting that it was fine when the hold started.
   */
  try {
    const { expireLots } = await import("@/lib/rewards/ledger");
    result.rewardLotsExpired = await expireLots();
  } catch (e) {
    result.errors.push(`rewardExpiry: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    const { releaseMaturedReferrals } = await import("@/lib/rewards/referrals");
    const referrals = await releaseMaturedReferrals();
    result.referralsReleased = referrals.released;
    result.referralsRejected = referrals.rejected;
  } catch (e) {
    result.errors.push(`referrals: ${e instanceof Error ? e.message : "failed"}`);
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
