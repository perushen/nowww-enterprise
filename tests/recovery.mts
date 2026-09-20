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
});

type Row = Record<string, unknown>;

let bookings: Row[];
let offers: Row[];
let events: Row[];
let notifications: Row[];
let conversations: Row[];
let refundCalls: Array<{ paymentIntent: string; idempotencyKey?: string }>;
let refundOutcome: "succeeded" | "pending" | "throw";

const HOUR_AGO = () => new Date(Date.now() - 3_600_000);

function reset() {
  bookings = [];
  offers = [];
  events = [];
  notifications = [];
  conversations = [];
  refundCalls = [];
  refundOutcome = "succeeded";
}

function stuckBooking(overrides: Row = {}): Row {
  return {
    id: "stuck", userId: "customer", type: "GROCERY", status: "PENDING",
    paymentStatus: "PAID", dispatchReady: true, driverId: null,
    fulfillment: "delivery", pickup: { lat: -29.85, lng: 31.02 },
    aiAgentLog: null, total: 120, totalCents: 12000,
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
      return true;
    }
    return row[key] === value;
  });
}

function conversationMatches(conversation: Row, where: Row): boolean {
  const { booking: bookingClause, ...own } = where;
  if (!matches(conversation, own)) return false;
  if (!bookingClause) return true;
  const booking = bookings.find((b) => b.id === conversation.bookingId);
  return Boolean(booking) && matches(booking!, bookingClause as Row);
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
    vendor: { findUnique: async () => ({ userId: "merchant" }) },
    ledgerEntry: { createMany: async () => ({ count: 0 }), findMany: async () => [] },
    // Push has its own suite. Inert stubs here keep this one isolated to the
    // dispatch and refund behaviour it is actually asserting.
    pushDevice: { findMany: async () => [], count: async () => 0 },
    notificationDelivery: {
      createMany: async () => ({ count: 0 }),
      findMany: async () => [],
      update: async () => null,
      count: async () => 0,
    },
    rewardEntry: {
      findMany: async () => [],
      create: async ({ data }: { data: Row }) => data,
      update: async ({ data }: { data: Row }) => data,
    },
    conversation: {
      // The `booking` clause is a relation filter: resolve it against the
      // booking this conversation belongs to, the way the database would.
      findMany: async ({ where, take }: { where: Row; take?: number }) =>
        conversations.filter((c) => conversationMatches(c, where)).slice(0, take ?? 200).map((c) => structuredClone(c)),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = conversations.filter((c) => conversationMatches(c, where));
        hit.forEach((c) => Object.assign(c, data));
        return { count: hit.length };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const ids = (where.id as Row | undefined)?.in as string[] | undefined;
        const before = conversations.length;
        conversations = conversations.filter((c) => !ids?.includes(String(c.id)));
        return { count: before - conversations.length };
      },
    },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
  },
});

// A stubbed provider: no network, no money, but the same call shape.
Object.assign(globalThis, {
  stripe: {
    refunds: {
      create: async (params: { payment_intent: string }, options?: { idempotencyKey?: string }) => {
        refundCalls.push({ paymentIntent: params.payment_intent, idempotencyKey: options?.idempotencyKey });
        if (refundOutcome === "throw") throw new Error("Provider unavailable");
        return { id: "re_1", status: refundOutcome };
      },
    },
  },
});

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
  assert.deepEqual(eventNames("stuck"), ["CANCELLED", "REFUND_REQUESTED", "REFUND_SUCCEEDED"]);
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


// Chat is personal data about two identifiable people. The retention promise is
// only worth what the sweep actually does, so this is the sweep doing it.
test("a conversation on a live booking is left open", async () => {
  reset();
  bookings.push(stuckBooking({ id: "live", status: "ASSIGNED", lifecycleUpdatedAt: HOUR_AGO() }));
  conversations.push({ id: "c1", bookingId: "live", status: "OPEN", closedAt: null });

  assert.deepEqual(await recovery.closeAndPruneChat(), { closed: 0, deleted: 0 });
  assert.equal(conversations[0].status, "OPEN");
});

test("a conversation is closed once the support window has passed, and not deleted yet", async () => {
  reset();
  bookings.push(stuckBooking({ id: "done", status: "COMPLETED", lifecycleUpdatedAt: new Date(Date.now() - 24 * 3_600_000) }));
  conversations.push({ id: "c1", bookingId: "done", status: "OPEN", closedAt: null });

  const first = await recovery.closeAndPruneChat();
  assert.deepEqual(first, { closed: 1, deleted: 0 });
  assert.equal(conversations[0].status, "CLOSED");
  assert.match(String(conversations[0].closeReason), /completed/);

  // Idempotent: a closed conversation is not closed again on the next tick.
  assert.deepEqual(await recovery.closeAndPruneChat(), { closed: 0, deleted: 0 });
});

test("a conversation closed longer ago than the retention period is deleted", async () => {
  reset();
  bookings.push(stuckBooking({ id: "old", status: "CANCELLED", lifecycleUpdatedAt: new Date(Date.now() - 24 * 3_600_000) }));
  conversations.push({
    id: "c1", bookingId: "old", status: "CLOSED",
    closedAt: new Date(Date.now() - 400 * 24 * 3_600_000),
  });

  assert.deepEqual(await recovery.closeAndPruneChat(), { closed: 0, deleted: 1 });
  assert.equal(conversations.length, 0);
});

test("the sweep reports what it closed and deleted", async () => {
  reset();
  bookings.push(stuckBooking({ id: "done", status: "COMPLETED", lifecycleUpdatedAt: new Date(Date.now() - 24 * 3_600_000) }));
  conversations.push({ id: "c1", bookingId: "done", status: "OPEN", closedAt: null });

  const result = await recovery.runRecoverySweep();
  assert.equal(result.chatClosed, 1);
  assert.equal(result.chatDeleted, 0);
});
