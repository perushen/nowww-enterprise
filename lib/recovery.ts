import { operationalPaymentGuard,readFinancialProvenance } from "@/lib/payment-provenance-server";
import type { VerifiedCommerceSettlementReceipt } from "@/lib/commerce-payment-snapshot";
import type { Prisma } from "@prisma/client";
import { knownTestPayment } from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe";
import { stripeMode } from "@/lib/env";
import { pilotConfig, dispatchExhausted, merchantOverdue, chatConfig } from "@/lib/pilot-config";
import { expireLapsedOffers, openWave } from "@/lib/dispatch-offers";
import { recordBookingEvent } from "@/lib/booking-events";
import { postFullRefundReversal } from "@/lib/ledger";
import { notifyCustomer, createNotification, notifyOperators } from "@/lib/notifications";
import { flushDeliveries } from "@/lib/push/queue";
import { logError } from "@/lib/observability";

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

 type SweepResult = {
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
  lateReferralRefundsReconciled:number;
  lateReferralRefundShortfallCents:number;
  /** Pending transfers asked about, resolved, and still unexplained. */
  transfersChecked: number;
  transfersSettled: number;
  transfersUnknown: number;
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
      paymentStatus: true,vendorId:true,paymentProvider:true,currency:true,creditAppliedCents:true,stripeSessionId:true,aiAgentLog:true,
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
  id: string; userId: string; stripePaymentIntentId: string | null; vendorId?: string | null;
},paymentGuard:Prisma.BookingWhereInput) {
  const cancelled = await prisma.booking.updateMany({
    where: {...paymentGuard,id: booking.id,status:"PENDING",driverId:null},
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
    title: "We could not find an Admiral",
    body: "Nobody was available for your request, so it has been cancelled and your payment is being returned.",
    type: "DISPATCH_FAILED",
  });

  // The store had prepared it and was told nothing; the operator learned only
  // by reading the board. Both hear it now, so the food is not handed to a
  // General who never comes and the operator can see why.
  try {
    const vendor = booking.vendorId
      ? await prisma.vendor.findUnique({ where: { id: booking.vendorId }, select: { userId: true } })
      : null;
    if (vendor) {
      await createNotification({
        userId: vendor.userId,
        title: "Order cancelled: no Admiral available",
        body: "No Admiral took this order in time, so it was cancelled and the customer is being refunded. Do not hand it over.",
        type: "DISPATCH_FAILED",
        data: { bookingId: booking.id, href: "/merchant" },
      });
    }
    await notifyOperators({
      title: "An order was cancelled: no Admiral took it",
      body: "A ready order waited past the dispatch window and was cancelled with a refund. Check Admirals are online.",
      type: "DISPATCH_FAILED",
      data: { bookingId: booking.id, href: "/admin/operations" },
    });
  } catch (e) {
    logError("[recovery.dispatchFailed.notify]", e);
  }

  await requestRefund(booking.id, booking.stripePaymentIntentId, "dispatch failure");
  return true;
}

/** Same JSON value, whatever order the keys came back in (jsonb reorders them). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object).sort();
  const kb = Object.keys(b as object).sort();
  return ka.length === kb.length && ka.every((k, i) =>
    k === kb[i] && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

type RefundFailure = {
  actorType: "SYSTEM" | "PROVIDER";
  actorId?: string | null;
  metadata: Record<string, string>;
};

/**
 * Record that a refund did not complete.
 *
 * On a retry, only when that says something new. A refund the provider still
 * reports as pending used to add a REFUND_REQUESTED and a REFUND_FAILED on
 * every sweep -- every few minutes, forever -- which buried the one failure an
 * operator needed to read and made "attempts" count sweeps, not attempts. The
 * retry itself still happens every sweep; only the identical repeat is not
 * written down.
 */
async function recordRefundFailure(bookingId: string, failure: RefundFailure, onlyIfChanged: boolean) {
  if (onlyIfChanged) {
    const last = await prisma.bookingEvent.findFirst({
      where: { bookingId, event: { in: ["REFUND_REQUESTED", "REFUND_FAILED", "REFUND_SUCCEEDED"] } },
      orderBy: { createdAt: "desc" },
      select: { event: true, actorId: true, metadata: true },
    });
    if (
      last?.event === "REFUND_FAILED" &&
      (last.actorId ?? null) === (failure.actorId ?? null) &&
      sameJson(last.metadata, failure.metadata)
    ) return;
  }
  await recordBookingEvent({ bookingId, event: "REFUND_FAILED", ...failure });
}

/**
 * Ask the provider for a refund, idempotently.
 *
 * The idempotency key is derived from the booking, so a retry asks about the
 * same refund rather than creating a second one.
 *
 * `retry` is the recovery sweep coming back to a refund already asked for: the
 * request is already on record, so it is not recorded again, and a failure is
 * recorded only if it differs from the last one.
 */
export async function requestRefund(
  bookingId: string,
  paymentIntentId: string | null,
  reason: string,
  opts: { retry?: boolean;verifiedLiveReceipt?:VerifiedCommerceSettlementReceipt } = {},
) {
  const booking = await prisma.booking.findUnique({where:{id:bookingId}});
  if(booking&&knownTestPayment(booking))return false;
  const retry = opts.retry === true;
  if (!retry) {
    await recordBookingEvent({
      bookingId, event: "REFUND_REQUESTED", actorType: "SYSTEM", metadata: { reason },
    });
  }
  const failed = (failure: RefundFailure) => recordRefundFailure(bookingId, failure, retry);

  if (booking?.paymentProvider === "paystack") {
    try {
      const { requestPaystackRefund } = await import("@/lib/paystack-payments");
      // The request was recorded above (or, on a retry, already exists), so
      // the Paystack path is not asked to record it a second time.
      return await requestPaystackRefund(bookingId, { recordRequest: false });
    } catch {
      await failed({actorType:"SYSTEM",metadata:{provider:"paystack",reason:"Refund not yet verified; recovery will reconcile the same request."}});
      return false;
    }
  }
  // Recovery must not infer live money from PAID or a currently configured key.
  const evidence=await readFinancialProvenance(bookingId);
  const fresh=opts.verifiedLiveReceipt;
  const immediate=!!booking&&booking.paymentStatus==="PAID"&&booking.paymentProvider==="stripe"&&
    evidence.verdict.kind==="UNKNOWN"&&evidence.verdict.reason==="PROCESSED_CHARGE_MISSING"&&
    fresh?.provider==="stripe"&&fresh.mode==="live"&&fresh.reference===booking.stripeSessionId&&
    fresh.paymentIntentId===booking.stripePaymentIntentId&&paymentIntentId===booking.stripePaymentIntentId&&
    fresh.currency.toLowerCase()===booking.currency.toLowerCase()&&fresh.amountCents===(booking.totalCents??Math.round(booking.total*100))-booking.creditAppliedCents;
  if(evidence.verdict.kind!=="LIVE_VERIFIED"&&!immediate){
    await failed({actorType:"SYSTEM",metadata:{reason:"Payment provenance requires reconciliation; no refund was requested from the provider."}});
    return false;
  }
  if (!paymentIntentId || paymentIntentId!==booking?.stripePaymentIntentId||stripeMode()!=="live") {
    await failed({
      actorType: "SYSTEM",
      metadata: { reason: paymentIntentId ? "live payment provider unavailable" : "no payment reference" },
    });
    return false;
  }

  try {
    const refund = await getStripe().refunds.create(
      { payment_intent: paymentIntentId },
      { idempotencyKey: `recovery:${bookingId}` },
    );
    if (refund.status !== "succeeded") {
      await failed({
        actorType: "PROVIDER", actorId: refund.id,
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
      logError("[recovery.refund.ledger]", e);
    }
    await recordBookingEvent({
      bookingId, event: "REFUND_SUCCEEDED", actorType: "PROVIDER", actorId: refund.id,
      previousState: "PAID", nextState: "REFUNDED",
    });
    return true;
  } catch (e) {
    await failed({
      actorType: "SYSTEM",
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
    if (await requestRefund(booking.id, booking.stripePaymentIntentId, "refund retry", { retry: true })) recovered++;
  }
  return { retried: candidates.length, recovered };
}

/**
 * Transfers the provider never told us about.
 *
 * A payout that has been handed to the bank is PENDING, and PENDING money is not
 * payable again -- which is right while it is genuinely moving, and wrong
 * forever. If the webhook is missed, the endpoint is down when it arrives, or the
 * provider stops retrying, that merchant's money stays "moving" and nobody can
 * pay them. Depending on a webhook arriving is depending on somebody else's
 * network.
 *
 * So the provider is asked. Only about rows that have had time to resolve, and
 * only a bounded number per sweep.
 *
 * It used to ask only about rows where the provider had given us a transfer
 * code, which quietly excluded the rows that need asking about most: when
 * `initiateTransfer` fails without saying whether the money moved, there IS no
 * transfer code -- the reply that would have carried it is what went missing.
 * Those rows sat PENDING, unchecked, until a person guessed at them. The
 * reference is ours and `verifyTransfer` takes a reference, so a missing code
 * was never a reason not to ask.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO: guess. A transfer the provider has no
 * record of is left PENDING and counted, not reversed. "No record" almost
 * certainly means the request never landed and the money never left -- but
 * almost certainly is not good enough to free money for a second attempt. The
 * cost of leaving it is an operator clicking a button; the cost of being wrong
 * is paying twice.
 *
 * A transfer waiting for a one-time pin answers "otp", which maps to PENDING, so
 * it stays exactly where it is. That is correct: it has not failed.
 */
async function reconcileStuckTransfers(take = 20) {
  const { transfersConfigured } = await import("@/lib/env");
  if (!transfersConfigured()) return { checked: 0, settled: 0, unknown: 0 };

  // Long enough that a healthy transfer has had every chance to report itself,
  // so this is reconciliation rather than polling.
  const olderThan = new Date(Date.now() - 10 * 60_000);
  const stuck = await prisma.payout.findMany({
    where: {
      status: "PENDING",
      rail: "PAYSTACK_TRANSFER",
      createdAt: { lt: olderThan },
    },
    orderBy: { createdAt: "asc" },
    take,
    select: { reference: true },
  });
  if (!stuck.length) return { checked: 0, settled: 0, unknown: 0 };

  const transfers = await import("@/lib/paystack-transfers");
  const payouts = await import("@/lib/payouts");

  let settled = 0;
  let unknown = 0;
  for (const row of stuck) {
    try {
      const outcome = await transfers.verifyTransfer(row.reference);
      const status = transfers.payoutStatusFor(outcome.status);
      if (status === "PENDING") continue;
      const moved = await payouts.settleTransferPayout({
        reference: row.reference,
        status,
        transferCode: outcome.transferCode || null,
        note: status === "REVERSED" ? `Provider reported ${outcome.status} on reconciliation` : null,
      });
      settled += moved.count;
    } catch {
      // The provider has no record, or could not be reached. Either way this is
      // not evidence the money did not leave, so nothing is written.
      unknown++;
    }
  }
  return { checked: stuck.length, settled, unknown };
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
      id:true,userId:true,vendorId:true,paidAt:true,paymentStatus:true,paymentProvider:true,totalCents:true,creditAppliedCents:true,currency:true,stripeSessionId:true,stripePaymentIntentId:true,aiAgentLog:true,
      events: { where: { event: "MERCHANT_PREPARING" }, select: { id: true }, take: 1 },
    },
  });

  let flagged = 0;
  for (const booking of overdue) {
    if (!merchantOverdue(booking.paidAt, Date.now(), config)||!await operationalPaymentGuard(booking)) continue;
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
    // should make. It is surfaced to the operator instead -- who until now was
    // told nothing -- and the customer, who saw "awaiting merchant" with no
    // word that anyone had noticed.
    try {
      await notifyOperators({
        title: "A paid order is waiting on a store",
        body: "A store has not started a paid order in time. Call the store, or cancel and refund it for the customer.",
        type: "MERCHANT_OVERDUE",
        data: { bookingId: booking.id, href: "/admin/operations" },
      });
      await notifyCustomer({
        userId: booking.userId,
        bookingId: booking.id,
        href: `/track/${booking.id}`,
        title: "Your store is taking longer than usual",
        body: "The store hasn't started your order yet. We've asked them and are following up. You can cancel for a refund while it hasn't started.",
        type: "MERCHANT_OVERDUE",
      });
    } catch (e) {
      logError("[recovery.merchantOverdue.notify]", e);
    }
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
    rewardLotsExpired:0,referralsReleased:0,referralsRejected:0,lateReferralRefundsReconciled:0,lateReferralRefundShortfallCents:0,
    transfersChecked: 0, transfersSettled: 0, transfersUnknown: 0, errors: [],
  };

  try {
    result.offersExpired = await expireLapsedOffers();
  } catch (e) {
    result.errors.push(`expireOffers: ${e instanceof Error ? e.message : "failed"}`);
  }

  try {
    for (const booking of await awaitingDispatch()) {
      const paymentGuard=await operationalPaymentGuard(booking);
      if(!paymentGuard)continue;
      // Out of budget: stop pretending a driver is coming.
      if (dispatchExhausted(booking.dispatchOpenedAt, Date.now(), config)) {
        if (await failDispatch(booking,paymentGuard)) result.dispatchFailures++;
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
    const transfers = await reconcileStuckTransfers();
    result.transfersChecked = transfers.checked;
    result.transfersSettled = transfers.settled;
    result.transfersUnknown = transfers.unknown;
  } catch (e) {
    result.errors.push(`transfers: ${e instanceof Error ? e.message : "failed"}`);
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

  try {
    const {reconcileLateReferralRefunds}=await import("@/lib/rewards/referrals");
    const late=await reconcileLateReferralRefunds();
    result.lateReferralRefundsReconciled=late.reconciled;
    result.lateReferralRefundShortfallCents=late.shortfallCents;
  } catch(e) {result.errors.push(`lateReferralRefunds: ${e instanceof Error?e.message:"failed"}`);}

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

  /**
   * Last, and deliberately not inside any try above: the row must say what the
   * run actually did, so it is written once everything else has been attempted.
   * A failure here must never fail the sweep -- the work is already done, and
   * losing the receipt is not worth losing the run.
   */
  try {
    await prisma.opsHeartbeat.upsert({
      where: { name: "recovery" },
      create: { name: "recovery", ranAt: new Date(), detail: result as object },
      update: { ranAt: new Date(), detail: result as object },
    });
  } catch (e) {
    result.errors.push(`heartbeat: ${e instanceof Error ? e.message : "failed"}`);
  }

  return result;
}
