import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no provider. Proves that the scheduled sweep gives up
// on a booking nobody will take, gives the money back, retries a refund that
// failed, and does none of it twice.
Object.assign(process.env, {
  NODE_ENV: "test",
  STRIPE_SECRET_KEY: "sk_test_isolated",
  NOWWW_DISPATCH_MAX_SECONDS: "600",
  NOWWW_MERCHANT_RESPONSE_SECONDS: "600",
  NOWWW_OFFER_TTL_SECONDS: "45",
  // The transfer reconciliation is part of the sweep and was never exercised
  // here, because without these it returns before doing anything.
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_recovery",
  PAYSTACK_TRANSFERS_ENABLED: "true",
});

type Row = Record<string, unknown>;

let bookings: Row[];
let offers: Row[];
let events: Row[];
let notifications: Row[];
let conversations: Row[];
let rewardLots: Row[];
let heartbeat: Row | null;
let payouts: Row[];
let ledgerRows: Row[];
/** Every transfer verification the sweep made, by reference. */
let verified: string[];
let verifyReply: (reference: string) => { status?: number; payload: unknown };
let refundCalls: Array<{ paymentIntent: string; idempotencyKey?: string }>;
let refundOutcome: "succeeded" | "pending" | "throw";

const HOUR_AGO = () => new Date(Date.now() - 3_600_000);

function reset() {
  bookings = [];
  offers = [];
  events = [];
  notifications = [];
  conversations = [];
  rewardLots = [];
  refundCalls = [];
  refundOutcome = "succeeded";
  payouts = [];
  ledgerRows = [];
  heartbeat = null;
  verified = [];
  verifyReply = () => ({ status: 404, payload: { status: false, message: "Transfer not found" } });
}

const ELEVEN_MINUTES_AGO = () => new Date(Date.now() - 11 * 60_000);

function pendingTransfer(overrides: Row = {}): Row {
  return {
    id: "po1", recipient: "MERCHANT", vendorId: "ven1", driverId: null,
    amountCents: 10_000, currency: "zar", reference: "nowww-payout-abc",
    status: "PENDING", rail: "PAYSTACK_TRANSFER", recordedById: "op",
    paidAt: ELEVEN_MINUTES_AGO(), createdAt: ELEVEN_MINUTES_AGO(),
    transferCode: "TRF_known", inFlightKey: "vendor:ven1", note: null,
    ...overrides,
  };
}

function stuckBooking(overrides: Row = {}): Row {
  // A settled provider booking owns both a frozen checkout and its accounting.
  ledgerRows.push(
    { bookingId: "stuck", account: "CUSTOMER", entryType: "CHARGE", amountCents: 12000, currency: "zar", reference: "stuck:charge" },
    { bookingId: "stuck", account: "PLATFORM", entryType: "TRANSPORT", amountCents: -12000, currency: "zar", reference: "stuck:transport-hold" },
  );
  return {
    id: "stuck", userId: "customer", type: "GROCERY", status: "PENDING",
    paymentStatus: "PAID", dispatchReady: true, driverId: null,
    fulfillment: "delivery", pickup: { lat: -29.85, lng: 31.02 },
    aiAgentLog: { stripeCheckout: { claimId: "owned-checkout", userId: "customer", totalCents: 12000, amountCents: 12000, creditCents: 0, currency: "zar", sessionId: "cs_stuck" } }, total: 120, totalCents: 12000, currency: "zar", creditAppliedCents: 0, paymentProvider: "stripe", stripeSessionId: "cs_stuck",
    dispatchOpenedAt: HOUR_AGO(), dispatchWave: 3,
    stripePaymentIntentId: "pi_stuck", paidAt: HOUR_AGO(),
    lifecycleUpdatedAt: HOUR_AGO(), vendorId: null, merchantStatus: "NOT_REQUIRED",
    ...overrides,
  };
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "events" || key === "NOT" || key === "OR") return true;
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return op.not === null ? row[key] !== null : row[key] !== op.not;
      if ("gte" in op) return (row[key] as Date) >= (op.gte as Date);
      if ("lte" in op) return (row[key] as Date) <= (op.lte as Date);
      if ("lt" in op) return row[key] !== null && (row[key] as Date) < (op.lt as Date);
      return true;
    }
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    booking: {
      findMany: async ({ where }: { where: Row }) => {
        let rows = bookings.filter((b) => matches(b, where));
        // The refund-retry query asks for bookings that requested a refund and
        // never got one; the fake models that relationship explicitly.
        if (where.events) rows = rows.filter((b) => events.some((e) => e.bookingId === b.id && e.event === "REFUND_REQUESTED"));
        if (where.NOT) rows = rows.filter((b) => !events.some((e) => e.bookingId === b.id && e.event === "REFUND_SUCCEEDED"));
        // The reward reconciliation asks for refunded bookings that still hold
        // live credit. This suite awards none, so the honest answer is none —
        // which is also the answer that proves the step ran rather than threw.
        if (where.rewardEntries) rows = [];
        return structuredClone(rows);
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = bookings.filter((b) => matches(b, where));
        hit.forEach((b) => Object.assign(b, data));
        return { count: hit.length };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = bookings.find((b) => b.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      findUnique: async ({ where }: { where: Row }) =>
        structuredClone(bookings.find((b) => b.id === where.id) ?? null),
    },
    dispatchOffer: {
      findMany: async ({ where }: { where: Row }) => offers.filter((o) => matches(o, where)),
      createMany: async ({ data }: { data: Row[] }) => { offers.push(...data); return { count: data.length }; },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = offers.filter((o) => matches(o, where));
        hit.forEach((o) => Object.assign(o, data));
        return { count: hit.length };
      },
    },
    bookingEvent: {
      create: async ({ data }: { data: Row }) => { events.push(data); return data; },
      findFirst: async ({ where }: { where: Row }) =>
        events.find((e) => e.bookingId === where.bookingId && e.event === where.event &&
          (e.metadata as Row | undefined)?.reason === (where.metadata as Row | undefined)?.equals) ?? null,
    },
    driver: { findMany: async () => [] },
    // Reward maintenance runs in the sweep whether or not rewards are switched on:
    // credit granted before a change still has to expire on time.
    rewardEntry: {
      findMany: async ({ where }: { where: Row }) => rewardLots.filter((r) => matches(r, where)),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = rewardLots.filter((r) => matches(r, where));
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
    },
    referral: { findMany: async () => [] },
    conversation: {
      findMany: async ({ where }: { where: Row }) => conversations.filter((c) => matches(c, where)),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = conversations.filter((c) => matches(c, where));
        hit.forEach((c) => Object.assign(c, data));
        return { count: hit.length };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const hit = conversations.filter((c) => matches(c, where));
        conversations = conversations.filter((c) => !hit.includes(c));
        return { count: hit.length };
      },
    },
    vendor: { findUnique: async () => ({ userId: "merchant" }) },
    user: { findMany: async () => [{ id: "operator" }] },
    // The receipt every sweep leaves. Without it here the heartbeat throws and
    // shows up as an extra sweep error, which is how this stub's absence was
    // found -- a test asserting exactly one error saw two.
    opsHeartbeat: {
      upsert: async ({ create, update }: { create: Row; update: Row }) => {
        heartbeat = heartbeat ? { ...heartbeat, ...update } : { ...create };
        return heartbeat;
      },
      findUnique: async () => heartbeat,
    },
    payout: {
      findUnique: async ({ where }: { where: Row }) => structuredClone(payouts.find(p => p.reference === where.reference) ?? null),
      findMany: async ({ where }: { where: Row }) => structuredClone(payouts.filter((p) => matches(p, where))),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = payouts.filter((p) => matches(p, where));
        hit.forEach((p) => Object.assign(p, data));
        return { count: hit.length };
      },
    },
    partialAdjustment: { findFirst: async () => null, findMany: async () => [] },
    ledgerEntry: {
      createMany: async ({ data }: { data: Row[] }) => { const fresh = data.filter(row => !ledgerRows.some(entry => entry.reference === row.reference)); ledgerRows.push(...fresh); return { count: fresh.length }; },
      findUnique: async ({ where }: { where: Row }) => ledgerRows.find(entry => entry.reference === where.reference) ?? null,
      findMany: async ({ where }: { where?: Row } = {}) => ledgerRows.filter(entry => {
        if (where?.account && entry.account !== where.account || where?.entryType && entry.entryType !== where.entryType) return false;
        const ref = where?.reference as { contains?: string; not?: { endsWith?: string } } | undefined;
        return (!ref?.contains || String(entry.reference).includes(ref.contains)) && (!ref?.not?.endsWith || !String(entry.reference).endsWith(ref.not.endsWith));
      }),
    },
    // Push has its own suite. Inert stubs here keep this one isolated to the
    // dispatch and refund behaviour it is actually asserting.
    pushDevice: { findMany: async () => [], count: async () => 0 },
    notificationDelivery: {
      createMany: async () => ({ count: 0 }),
      findMany: async () => [],
      update: async () => null,
      count: async () => 0,
    },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
  },
});

const recoveryDb = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
recoveryDb.$queryRaw = async () => [];
recoveryDb.$transaction = async (work: (tx: typeof recoveryDb) => Promise<unknown>) => work(recoveryDb);

// A stubbed provider: no network, no money, but the same verified facts.
Object.assign(globalThis, {
  stripe: {
    refunds: {
      create: async (params: { payment_intent: string }, options?: { idempotencyKey?: string }) => {
        refundCalls.push({ paymentIntent: params.payment_intent, idempotencyKey: options?.idempotencyKey });
        if (refundOutcome === "throw") throw new Error("Provider unavailable");
        return { id: "re_1", status: refundOutcome, amount: 12000, currency: "zar", payment_intent: params.payment_intent };
      },
      retrieve: async () => ({ id: "re_1", status: refundOutcome, amount: 12000, currency: "zar", payment_intent: "pi_stuck" }),
    },
  },
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.paystack.co/transfer/verify/")) {
    const reference = decodeURIComponent(url.split("/transfer/verify/")[1]);
    verified.push(reference);
    const answer = verifyReply(reference);
    return new Response(JSON.stringify(answer.payload), {
      status: answer.status ?? 200, headers: { "content-type": "application/json" },
    });
  }
  return realFetch(input, init);
}) as typeof fetch;

const recovery = await import("../lib/recovery");

const eventNames = (bookingId: string) =>
  events.filter((e) => e.bookingId === bookingId).map((e) => e.event);

test("an order nobody took is cancelled, the customer told, and the money returned", async () => {
  reset();
  bookings = [stuckBooking()];
  const result = await recovery.runRecoverySweep();

  assert.equal(result.dispatchFailures, 1);
  assert.equal(bookings[0].status, "CANCELLED");
  assert.equal(bookings[0].dispatchReady, false);
  assert.equal(bookings[0].paymentStatus, "REFUNDED");
  assert.equal(refundCalls.length, 1);
  assert.equal(refundCalls[0].idempotencyKey, "recovery:stuck");
  assert.equal(notifications.some((n) => n.type === "DISPATCH_FAILED"), true);
  assert.deepEqual(eventNames("stuck"), ["CANCELLED", "REFUND_REQUESTED", "REFUND_PROVIDER_CONFIRMED", "REFUND_SUCCEEDED"]);
});

test("a booking still inside its dispatch budget is left alone", async () => {
  reset();
  bookings = [stuckBooking({ dispatchOpenedAt: new Date(Date.now() - 60_000) })];
  const result = await recovery.runRecoverySweep();
  assert.equal(result.dispatchFailures, 0);
  assert.equal(bookings[0].status, "PENDING");
  assert.equal(refundCalls.length, 0);
});

test("a booking that has not started dispatching is not treated as overdue", async () => {
  reset();
  bookings = [stuckBooking({ dispatchOpenedAt: null, dispatchWave: 0 })];
  const result = await recovery.runRecoverySweep();
  assert.equal(result.dispatchFailures, 0);
  assert.equal(bookings[0].status, "PENDING");
});

test("running the sweep twice does not cancel or refund twice", async () => {
  reset();
  bookings = [stuckBooking()];
  await recovery.runRecoverySweep();
  const callsAfterFirst = refundCalls.length;
  await recovery.runRecoverySweep();
  assert.equal(refundCalls.length, callsAfterFirst, "the provider is not asked again");
  assert.equal(eventNames("stuck").filter((e) => e === "CANCELLED").length, 1);
});

test("a refund the provider did not complete is recorded as failed, not as done", async () => {
  reset();
  refundOutcome = "pending";
  bookings = [stuckBooking()];
  await recovery.runRecoverySweep();

  assert.equal(bookings[0].status, "CANCELLED");
  assert.equal(bookings[0].paymentStatus, "PAID", "an incomplete refund never marks the order refunded");
  assert.equal(eventNames("stuck").includes("REFUND_SUCCEEDED"), false);
  assert.equal(eventNames("stuck").includes("REFUND_FAILED"), true);
});

test("a failed refund is retried on a later sweep and can recover", async () => {
  reset();
  refundOutcome = "throw";
  bookings = [stuckBooking()];
  await recovery.runRecoverySweep();
  assert.equal(bookings[0].paymentStatus, "PAID");
  assert.equal(eventNames("stuck").includes("REFUND_FAILED"), true);

  // The provider comes back. The sweep must pick the order up again.
  refundOutcome = "succeeded";
  const second = await recovery.runRecoverySweep();
  assert.equal(second.refundsRetried, 1);
  assert.equal(second.refundsRecovered, 1);
  assert.equal(bookings[0].paymentStatus, "REFUNDED");
});

test("an order with no payment reference fails closed rather than pretending", async () => {
  reset();
  bookings = [stuckBooking({ stripePaymentIntentId: null })];
  await recovery.runRecoverySweep();
  assert.equal(refundCalls.length, 0);
  assert.equal(bookings[0].paymentStatus, "PAID");
  assert.equal(eventNames("stuck").includes("REFUND_FAILED"), true);
});

test("lapsed offers are expired so a failed wave stops looking live", async () => {
  reset();
  bookings = [stuckBooking({ dispatchOpenedAt: new Date(Date.now() - 60_000) })];
  offers = [
    { bookingId: "stuck", driverId: "a", status: "OFFERED", expiresAt: new Date(Date.now() - 1000) },
    { bookingId: "stuck", driverId: "b", status: "OFFERED", expiresAt: new Date(Date.now() + 60_000) },
  ];
  const result = await recovery.runRecoverySweep();
  assert.equal(result.offersExpired, 1);
  assert.equal(offers[0].status, "EXPIRED");
  assert.equal(offers[1].status, "OFFERED", "a live offer is left alone");
});

test("a merchant sitting on a paid order is chased once, not every minute", async () => {
  reset();
  bookings = [stuckBooking({
    id: "waiting", status: "PENDING", dispatchReady: false, dispatchOpenedAt: null,
    vendorId: "store", merchantStatus: "PENDING", paidAt: HOUR_AGO(),
  })];
  const first = await recovery.runRecoverySweep();
  assert.equal(first.merchantTimeouts, 1);
  assert.equal(notifications.some((n) => n.type === "MERCHANT_OVERDUE"), true);

  const second = await recovery.runRecoverySweep();
  assert.equal(second.merchantTimeouts, 0, "the escalation is recorded once");
});

test("a merchant still inside its window is not chased", async () => {
  reset();
  bookings = [stuckBooking({
    id: "waiting", dispatchReady: false, dispatchOpenedAt: null,
    vendorId: "store", merchantStatus: "PENDING", paidAt: new Date(Date.now() - 60_000),
  })];
  const result = await recovery.runRecoverySweep();
  assert.equal(result.merchantTimeouts, 0);
  assert.equal(notifications.length, 0);
});

test("one failing step does not stop the others", async () => {
  reset();
  bookings = [stuckBooking()];
  const prisma = (globalThis as unknown as { prisma: Row }).prisma as Row;
  const offersApi = prisma.dispatchOffer as Row;
  const original = offersApi.updateMany;
  offersApi.updateMany = async () => { throw new Error("offer table unavailable"); };

  const result = await recovery.runRecoverySweep();
  offersApi.updateMany = original;

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /expireOffers/);
  assert.equal(result.dispatchFailures, 1, "dispatch recovery still ran");
});

test("a thread whose support window has run out is closed", async () => {
  reset();
  conversations = [
    { id: "past", status: "OPEN", closesAt: new Date(Date.now() - 60_000), closedAt: null },
    { id: "live", status: "OPEN", closesAt: new Date(Date.now() + 60_000), closedAt: null },
  ];
  const result = await recovery.runRecoverySweep();

  assert.equal(result.chatsClosed, 1);
  assert.equal(conversations.find((c) => c.id === "past")!.status, "CLOSED");
  assert.equal(conversations.find((c) => c.id === "live")!.status, "OPEN", "a live window is not closed early");

  // Running again finds nothing: the step is idempotent like every other one.
  const second = await recovery.runRecoverySweep();
  assert.equal(second.chatsClosed, 0);
});

test("a closed thread is purged once its retention period is up, and not before", async () => {
  reset();
  const old = new Date(Date.now() - 200 * 86_400_000);
  conversations = [
    { id: "ancient", status: "CLOSED", closesAt: old, closedAt: old },
    { id: "recent", status: "CLOSED", closesAt: new Date(), closedAt: new Date() },
    // Still open, however old. A long-running order is never cut off mid-sentence.
    { id: "open-old", status: "OPEN", closesAt: null, closedAt: null },
  ];
  const result = await recovery.runRecoverySweep();

  assert.equal(result.chatsPurged, 1);
  assert.deepEqual(conversations.map((c) => c.id), ["recent", "open-old"]);
});

test("reward credit expires on time, and only what is past its date", async () => {
  reset();
  rewardLots = [
    { id: "old", status: "POSTED", lotId: null, amountCents: 1000, expiresAt: new Date(Date.now() - 86_400_000) },
    { id: "live", status: "POSTED", lotId: null, amountCents: 1000, expiresAt: new Date(Date.now() + 86_400_000) },
    { id: "forever", status: "POSTED", lotId: null, amountCents: 500, expiresAt: null },
  ];
  const result = await recovery.runRecoverySweep();

  assert.equal(result.rewardLotsExpired, 1);
  assert.equal(rewardLots.find((r) => r.id === "old")!.status, "VOIDED");
  assert.equal(rewardLots.find((r) => r.id === "live")!.status, "POSTED");
  assert.equal(rewardLots.find((r) => r.id === "forever")!.status, "POSTED", "no date means no expiry");

  const second = await recovery.runRecoverySweep();
  assert.equal(second.rewardLotsExpired, 0, "and it does not expire the same lot twice");
});

/**
 * Reconciling transfers the provider never reported on.
 *
 * A PENDING payout is not payable again, so one that never resolves freezes a
 * merchant's money. Waiting for a webhook is depending on somebody else's
 * network, so the sweep asks.
 */
test("a transfer the provider has since completed is settled without a webhook", async () => {
  reset();
  payouts = [pendingTransfer()];
  verifyReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_known", reference: "nowww-payout-abc", status: "success", amount: 10_000, currency: "ZAR" } } });

  await recovery.runRecoverySweep();
  assert.deepEqual(verified, ["nowww-payout-abc"]);
  assert.equal(payouts[0].status, "RECORDED");
  assert.equal(payouts[0].inFlightKey, null, "and the merchant is payable again");
});

/**
 * The gap that made holding a payout unsafe.
 *
 * When initiateTransfer fails without saying whether the money moved, the row
 * is held PENDING on purpose -- but there is no transfer code, because the
 * reply that would have carried it is exactly what went missing. The sweep used
 * to filter on `transferCode: { not: null }`, so these rows, the ones most in
 * need of asking about, were the only ones it never asked about.
 */
test("a payout held after a lost reply is reconciled, though it has no transfer code", async () => {
  reset();
  payouts = [pendingTransfer({ transferCode: null })];
  verifyReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_found", reference: "nowww-payout-abc", status: "success", amount: 10_000, currency: "ZAR" } } });

  await recovery.runRecoverySweep();
  assert.deepEqual(verified, ["nowww-payout-abc"], "it must be asked about at all");
  assert.equal(payouts[0].status, "RECORDED", "the money did leave, and now it is recorded");
  assert.equal(payouts[0].transferCode, "TRF_found", "with the handle it was missing");
});

test("a transfer the provider has no record of is left alone, not freed on a guess", async () => {
  reset();
  payouts = [pendingTransfer({ transferCode: null })];
  // 404 almost certainly means the request never landed. Almost certainly is
  // not good enough to make money payable again: an operator releases it, with
  // a reason, and signs their name to the judgement.
  verifyReply = () => ({ status: 404, payload: { status: false, message: "Transfer not found" } });

  await recovery.runRecoverySweep();
  assert.equal(payouts[0].status, "PENDING");
  assert.equal(payouts[0].inFlightKey, "vendor:ven1", "still holding the slot");
});

test("a transfer waiting for a one-time pin is not mistaken for a failure", async () => {
  reset();
  payouts = [pendingTransfer()];
  verifyReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_known", reference: "nowww-payout-abc", status: "otp", amount: 10_000, currency: "ZAR" } } });

  await recovery.runRecoverySweep();
  assert.equal(payouts[0].status, "PENDING", "it has not failed; it is waiting for a person");
});

test("a transfer the provider says failed is reversed and the money freed", async () => {
  reset();
  payouts = [pendingTransfer()];
  verifyReply = () => ({ payload: { status: true, data: { transfer_code: "TRF_known", reference: "nowww-payout-abc", status: "failed", amount: 10_000, currency: "ZAR" } } });

  await recovery.runRecoverySweep();
  assert.equal(payouts[0].status, "REVERSED");
  assert.equal(payouts[0].inFlightKey, null);
  assert.match(String(payouts[0].note), /reconciliation/);
});

test("a payout too recent to have resolved is not polled", async () => {
  reset();
  payouts = [pendingTransfer({ createdAt: new Date(), paidAt: new Date() })];
  await recovery.runRecoverySweep();
  assert.deepEqual(verified, [], "reconciliation, not polling");
  assert.equal(payouts[0].status, "PENDING");
});

test("a provider outage during the sweep changes nothing and does not stop the rest", async () => {
  reset();
  payouts = [pendingTransfer()];
  bookings = [stuckBooking()];
  verifyReply = () => ({ status: 503, payload: { status: false, message: "Service unavailable" } });

  await recovery.runRecoverySweep();
  assert.equal(payouts[0].status, "PENDING", "not evidence the money did not leave");
  assert.ok(eventNames("stuck").length > 0, "and the rest of the sweep still ran");
});

test("a manual EFT is never sent to the provider to be reconciled", async () => {
  reset();
  payouts = [pendingTransfer({ rail: "MANUAL", transferCode: null, reference: "FNB-88213" })];
  await recovery.runRecoverySweep();
  assert.deepEqual(verified, [], "there is no provider record of a payment a person made by hand");
});

test("every sweep leaves proof that it ran", async () => {
  reset();
  await recovery.runRecoverySweep();
  assert.ok(heartbeat, "no receipt was written");
  assert.equal(heartbeat!.name, "recovery");
  assert.ok(heartbeat!.ranAt instanceof Date);
  // The receipt records what the run did, so an operator reading it back can
  // tell a sweep that found nothing from one that never ran.
  assert.ok(heartbeat!.detail && typeof heartbeat!.detail === "object");
});

test("a sweep whose steps all failed still leaves proof that it ran", async () => {
  reset();
  // The receipt is what distinguishes a broken sweep from an absent one, so it
  // must survive the case where everything inside the sweep went wrong.
  bookings = [stuckBooking()];
  refundOutcome = "throw";
  await recovery.runRecoverySweep();
  assert.ok(heartbeat, "a failing sweep left no receipt, so it looks like one that never ran");
});

const toWhom = (type: string) => notifications.filter((n) => n.type === type).map((n) => n.userId).sort();

test("an order cancelled for want of a General is told to its store and the operators, not only the customer", async () => {
  reset();
  bookings = [stuckBooking({ vendorId: "store" })];
  await recovery.runRecoverySweep();
  assert.deepEqual(toWhom("DISPATCH_FAILED"), ["customer", "merchant", "operator"]);
  const store = notifications.find((n) => n.type === "DISPATCH_FAILED" && n.userId === "merchant")!;
  assert.match(String(store.body), /Do not hand it over/);
});

test("a store sitting on a paid order is escalated to the operators and the customer is told", async () => {
  reset();
  bookings = [stuckBooking({
    id: "waiting", status: "PENDING", dispatchReady: false, dispatchOpenedAt: null,
    vendorId: "store", merchantStatus: "PENDING", paidAt: HOUR_AGO(),
  })];
  await recovery.runRecoverySweep();
  assert.deepEqual(toWhom("MERCHANT_OVERDUE"), ["customer", "merchant", "operator"]);
  await recovery.runRecoverySweep();
  assert.equal(toWhom("MERCHANT_OVERDUE").length, 3, "nobody is told twice");
});
