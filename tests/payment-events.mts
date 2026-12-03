import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no provider. Proves that a provider event is recorded
// before it is acted on, runs at most once, survives a transient failure, and
// that decisions a person must make are queued rather than guessed.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

let bookingRow: Row;
let events: Map<string, Row>;
let notifications: Row[];
let failBookingReads: boolean;
let bookingMissing: boolean;
let bookingAudit: Row[];

function reset() {
  bookingRow = {
    id: "booking", userId: "owner", type: "RIDE", status: "PENDING",
    paymentStatus: "UNPAID", total: 249.99, currency: "zar",
    stripeSessionId: "session", stripePaymentIntentId: "pi",
    vendorId: null, aiAgentLog: null, orderLines: [],
  };
  events = new Map();
  notifications = [];
  failBookingReads = false;
  bookingMissing = false;
  bookingAudit = [];
}
reset();

function duplicate() {
  const err = new Error("Unique constraint failed on providerEventId");
  (err as Error & { code?: string }).code = "P2002";
  return err;
}

Object.assign(globalThis, {
  prisma: {
    paymentEvent: {
      create: async ({ data }: { data: Row }) => {
        const key = String(data.providerEventId);
        if (events.has(key)) throw duplicate();
        const row = { ...data, receivedAt: new Date() };
        events.set(key, row);
        return row;
      },
      findUnique: async ({ where }: { where: Row }) => events.get(String(where.providerEventId)) ?? null,
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = events.get(String(where.providerEventId));
        if (!row) throw new Error("Payment event not found");
        Object.assign(row, data);
        return row;
      },
    },
    booking: {
      findUnique: async () => {
        if (failBookingReads) throw new Error("Database unavailable");
        return bookingMissing ? null : structuredClone(bookingRow);
      },
      findFirst: async () => {
        if (failBookingReads) throw new Error("Database unavailable");
        return bookingMissing ? null : structuredClone(bookingRow);
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (typeof where.paymentStatus === "string" && where.paymentStatus !== bookingRow.paymentStatus) return { count: 0 };
        if (where.stripeSessionId && where.stripeSessionId !== bookingRow.stripeSessionId) return { count: 0 };
        if (where.stripePaymentIntentId && where.stripePaymentIntentId !== bookingRow.stripePaymentIntentId) return { count: 0 };
        Object.assign(bookingRow, data);
        return { count: 1 };
      },
    },
    inventoryReservation: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
    vendor: { findUnique: async () => null },
    driver: { findMany: async () => [] },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      upsert: async ({ create }: { create: Row }) => { const existing = notifications.find(n => n.id === create.id); if (existing) return existing; notifications.push(create); return create; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
  },
});

// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: { create: async ({ data }: { data: Row }) => { bookingAudit.push(data); return data; }, findFirst: async () => bookingAudit.find(e => e.event === "PAYMENT_CONFIRMED") ?? null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [], findUnique: async () => null },
  partialAdjustment: { findFirst: async () => null },
  rewardEntry: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
});
const paymentDb = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
paymentDb.$queryRaw = async () => [];
paymentDb.$transaction = async (work: (tx: typeof paymentDb) => Promise<unknown>) => work(paymentDb);
const payments = await import("../lib/payments");

const paidSession = (patch: Row = {}) => ({
  id: "session", status: "complete", payment_status: "paid",
  amount_total: 24999, currency: "zar", payment_intent: "pi",
  metadata: { bookingId: "booking", userId: "owner" },
  ...patch,
});

const stripeEvent = (id: string, type: string, object: Row) =>
  ({ id, type, data: { object } }) as never;

test("a first delivery is recorded, processed and settled", async () => {
  reset();
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_1", "checkout.session.completed", paidSession()),
  );
  assert.equal(result.duplicate, false);
  assert.equal(result.status, "PROCESSED");
  assert.equal(bookingRow.paymentStatus, "PAID");

  const stored = events.get("evt_1")!;
  assert.equal(stored.status, "PROCESSED");
  assert.equal(stored.bookingId, "booking");
  assert.equal(stored.amountCents, 24999);
  assert.equal(stored.currency, "zar");
  assert.ok(stored.processedAt, "a decided event records when it was processed");
});

test("a replay of a decided event does not settle again", async () => {
  reset();
  await payments.receiveStripeEvent(stripeEvent("evt_1", "checkout.session.completed", paidSession()));
  bookingRow.paymentStatus = "REFUNDED";

  const replay = await payments.receiveStripeEvent(
    stripeEvent("evt_1", "checkout.session.completed", paidSession()),
  );
  assert.equal(replay.duplicate, true);
  assert.equal(replay.status, "PROCESSED");
  assert.equal(bookingRow.paymentStatus, "REFUNDED", "a replay must not revive a refunded order");
  assert.equal(events.size, 1);
});

test("a handler failure is recorded and rethrown so the provider retries", async () => {
  reset();
  failBookingReads = true;
  await assert.rejects(
    payments.receiveStripeEvent(stripeEvent("evt_2", "checkout.session.completed", paidSession())),
  );
  assert.equal(events.get("evt_2")!.status, "FAILED");
  assert.equal(bookingRow.paymentStatus, "UNPAID");
});

test("a retry after a failure is allowed to run again", async () => {
  reset();
  failBookingReads = true;
  await assert.rejects(
    payments.receiveStripeEvent(stripeEvent("evt_2", "checkout.session.completed", paidSession())),
  );

  failBookingReads = false;
  const retry = await payments.receiveStripeEvent(
    stripeEvent("evt_2", "checkout.session.completed", paidSession()),
  );
  assert.equal(retry.replayed, true);
  assert.equal(retry.status, "PROCESSED");
  assert.equal(bookingRow.paymentStatus, "PAID");
  assert.equal(events.size, 1, "a retry reuses the original receipt");
});

test("a session that does not match its booking is queued, not retried forever", async () => {
  reset();
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_3", "checkout.session.completed", paidSession({ amount_total: 100 })),
  );
  assert.equal(result.status, "NEEDS_REVIEW");
  assert.equal(bookingRow.paymentStatus, "UNPAID", "a mismatch never settles");
  assert.match(String(events.get("evt_3")!.detail), /does not match/i);
});

test("a settled session with no booking is queued for an operator", async () => {
  reset();
  bookingMissing = true;
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_4", "checkout.session.completed", paidSession({ metadata: {} })),
  );
  assert.equal(result.status, "NEEDS_REVIEW");
  assert.match(String(result.detail), /no matching booking/i);
});

test("an unpaid completed session is ignored without settling", async () => {
  reset();
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_5", "checkout.session.completed", paidSession({ payment_status: "unpaid" })),
  );
  assert.equal(result.status, "IGNORED");
  assert.equal(bookingRow.paymentStatus, "UNPAID");
});

test("a partial refund is queued with its amount and never marks the order refunded", async () => {
  reset();
  bookingRow.paymentStatus = "PAID";
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_6", "charge.refunded", { payment_intent: "pi", refunded: false, amount_refunded: 5000 }),
  );
  assert.equal(result.status, "NEEDS_REVIEW");
  assert.match(String(result.detail), /5000 cents/);
  assert.equal(bookingRow.paymentStatus, "PAID");
});

test("a full refund settles, but mismatched amounts never mark the order refunded", async () => {
  reset();
  bookingRow.paymentStatus = "PAID";
  const exact = await payments.receiveStripeEvent(
    stripeEvent("evt_7", "charge.refunded", { payment_intent: "pi", refunded: true, amount_refunded: 24999 }),
  );
  assert.equal(exact.status, "PROCESSED");
  assert.equal(bookingRow.paymentStatus, "REFUNDED");

  reset();
  bookingRow.paymentStatus = "PAID";
  const odd = await payments.receiveStripeEvent(
    stripeEvent("evt_8", "charge.refunded", { payment_intent: "pi", refunded: true, amount_refunded: 20000 }),
  );
  assert.equal(odd.status, "NEEDS_REVIEW");
  assert.match(String(odd.detail), /20000 cents against an order of 24999 cents/);
  assert.equal(bookingRow.paymentStatus, "PAID");
});

test("an unrelated event type is recorded and ignored", async () => {
  reset();
  const result = await payments.receiveStripeEvent(
    stripeEvent("evt_9", "customer.created", { id: "cus_1" }),
  );
  assert.equal(result.status, "IGNORED");
  assert.equal(events.get("evt_9")!.type, "customer.created");
});

test("repeat visits to the success page record one confirmation", async () => {
  reset();
  const receipt = {
    sessionId: "session", bookingId: "booking", paymentIntentId: "pi",
    amountCents: 24999, currency: "zar", status: "PROCESSED" as const,
  };
  await payments.recordClientConfirmation(receipt);
  await payments.recordClientConfirmation(receipt);
  assert.equal(events.size, 1);
  assert.equal(events.get("session_confirm:session")!.status, "PROCESSED");
});

 test("a delayed failure for an old checkout cannot fail a newer payment attempt", async () => {
  reset(); bookingRow.paymentStatus="PENDING"; bookingRow.stripeSessionId="new_session";
  await payments.receiveStripeEvent(stripeEvent("stale_failure", "checkout.session.expired", {id:"old_session",metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"PENDING");
  assert.equal(notifications.length,0);
  await payments.receiveStripeEvent(stripeEvent("current_failure", "checkout.session.expired", {id:"new_session",metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"FAILED");
 });
 test("a payment-intent failure cannot affect a different intent", async () => {
  reset(); bookingRow.paymentStatus="PENDING";
  await payments.receiveStripeEvent(stripeEvent("stale_intent", "payment_intent.payment_failed", {id:"old_pi",metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"PENDING");
 });


test("locked settlement rejects an amount that changed after earlier validation", async () => {
  reset();
  bookingRow.creditAppliedCents = 500;
  await assert.rejects(payments.markBookingPaid({ bookingId: "booking", mode: "webhook", provider: "stripe", stripeSessionId: "session", chargedCents: 24999 }), /amount changed during settlement/);
  assert.equal(bookingRow.paymentStatus, "UNPAID");
  assert.equal(notifications.length, 0);
  assert.equal(bookingAudit.length, 0);
});

test("locked settlement rejects changed session or provider ownership", async () => {
  for (const changed of [{ stripeSessionId: "new_session" }, { paymentProvider: "paystack" }]) {
    reset();
    Object.assign(bookingRow, changed);
    await assert.rejects(payments.markBookingPaid({ bookingId: "booking", mode: "webhook", provider: "stripe", stripeSessionId: "session", chargedCents: 24999 }), /changed during settlement/);
    assert.equal(bookingRow.paymentStatus, "UNPAID");
    assert.equal(notifications.length, 0);
  }
});
