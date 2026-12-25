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

function reset() {
  bookingRow = {
    id: "booking", userId: "owner", type: "RIDE", status: "PENDING",
    paymentStatus: "UNPAID", total: 249.99,totalCents:24999,creditAppliedCents:0,currency: "zar",paymentProvider:"stripe",
    stripeSessionId:"cs_live_session",stripePaymentIntentId:"pi_fixture",
    vendorId: null, aiAgentLog: null, orderLines: [],
  };
  events = new Map();
  notifications = [];
  failBookingReads = false;
  bookingMissing = false;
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
      findFirst:async({where}:{where:Row})=>[...events.values()].find(row=>Object.entries(where).every(([key,value])=>row[key]===value))??null,
      findMany:async({where}: {where:Row})=>[...events.values()].filter(row=>Object.entries(where).every(([key,value])=>row[key]===value)),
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
      findUnique: async (args?:{select?:Row}) => {
        if (failBookingReads) throw new Error("Database unavailable");
        return bookingMissing ? null : structuredClone(args?.select?.paymentEvents?{...bookingRow,paymentEvents:[...events.values()].filter(e=>e.bookingId===bookingRow.id)}:bookingRow);
      },
      findFirst: async () => {
        if (failBookingReads) throw new Error("Database unavailable");
        return bookingMissing ? null : structuredClone(bookingRow);
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if(where.paymentEvents&&[...events.values()].some(e=>e.bookingId===bookingRow.id&&Object.entries((where.paymentEvents as {none:Row}).none).every(([key,value])=>e[key]===value)))return {count:0};
        if (typeof where.paymentStatus === "string" && where.paymentStatus !== bookingRow.paymentStatus) return { count: 0 };
        if (where.stripeSessionId && where.stripeSessionId !== bookingRow.stripeSessionId) return { count: 0 };
        if (where.stripePaymentIntentId && where.stripePaymentIntentId !== bookingRow.stripePaymentIntentId) return { count: 0 };
        Object.assign(bookingRow, data);
        return { count: 1 };
      },
    },
    vendor: { findUnique: async () => null },
    driver: { findMany: async () => [] },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
  },
});

// The audit trail and ledger are written on real lifecycle moves. These suites
// are not asserting them, so they get inert stubs: without them the resilient
// catch in the production code would fill the output with misleading errors.
Object.assign((globalThis as unknown as { prisma: Record<string, unknown> }).prisma, {
  bookingEvent: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.bookingEvent ?? { create: async () => null },
  ledgerEntry: (globalThis as unknown as { prisma: Record<string, unknown> }).prisma.ledgerEntry ?? { createMany: async () => ({ count: 0 }), findMany: async () => [] },
});
const payments = await import("../lib/payments");

const paidSession = (patch: Row = {}) => ({
  id: "cs_live_session", status: "complete", payment_status: "paid",
  amount_total: 24999, currency: "zar", payment_intent: "pi_fixture",livemode:true,
  metadata: { bookingId: "booking", userId: "owner" },
  ...patch,
});

const stripeEvent = (id: string, type: string, object: Row) =>
  ({ id, type, livemode:object.livemode, data: { object } }) as never;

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
    stripeEvent("evt_6", "charge.refunded", { payment_intent: "pi_fixture", refunded: false, amount_refunded: 5000 }),
  );
  assert.equal(result.status, "NEEDS_REVIEW");
  assert.match(String(result.detail), /5000 cents/);
  assert.equal(bookingRow.paymentStatus, "PAID");
});

test("a full refund settles, but mismatched amounts never mark the order refunded", async () => {
  reset();
  await payments.receiveStripeEvent(stripeEvent("evt_original","checkout.session.completed",paidSession()));
  const exact = await payments.receiveStripeEvent(
    stripeEvent("evt_7", "charge.refunded", { payment_intent: "pi_fixture", refunded: true, amount_refunded: 24999,amount:24999,currency:"zar",livemode:true }),
  );
  assert.equal(exact.status, "PROCESSED");
  assert.equal(events.get("evt_7")?.detail,"Verified full live refund.");
  assert.equal(bookingRow.paymentStatus, "REFUNDED");

  reset();
  bookingRow.paymentStatus = "PAID";
  const odd = await payments.receiveStripeEvent(
    stripeEvent("evt_8", "charge.refunded", { payment_intent: "pi_fixture", refunded: true, amount_refunded: 20000,amount:24999,currency:"zar",livemode:true }),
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
    sessionId: "cs_live_session", bookingId: "booking", paymentIntentId: "pi_fixture",
    amountCents: 24999, currency: "zar", status: "PROCESSED" as const,
  };
  await payments.recordClientConfirmation(receipt);
  await payments.recordClientConfirmation(receipt);
  assert.equal(events.size, 1);
  assert.equal(events.get("session_confirm:cs_live_session")!.status, "PROCESSED");
});

 test("a delayed failure for an old checkout cannot fail a newer payment attempt", async () => {
  reset(); bookingRow.paymentStatus="PENDING"; bookingRow.stripeSessionId="new_session";
  await payments.receiveStripeEvent(stripeEvent("stale_failure", "checkout.session.expired", {id:"old_session",livemode:true,metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"PENDING");
  assert.equal(notifications.length,0);
  await payments.receiveStripeEvent(stripeEvent("current_failure", "checkout.session.expired", {id:"new_session",livemode:true,metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"FAILED");
 });
 test("a payment-intent failure cannot affect a different intent", async () => {
  reset(); bookingRow.paymentStatus="PENDING";
  await payments.receiveStripeEvent(stripeEvent("stale_intent", "payment_intent.payment_failed", {id:"old_pi",metadata:{bookingId:"booking"}}));
  assert.equal(bookingRow.paymentStatus,"PENDING");
 });

test("live refund observation without verified original charge remains operator review",async()=>{
 reset();bookingRow.paymentStatus="PAID";
 const r=await payments.receiveStripeEvent(stripeEvent("evt_unproven_refund","charge.refunded",{payment_intent:"pi_fixture",refunded:true,amount:24999,amount_refunded:24999,currency:"zar",livemode:true}));
 assert.equal(r.status,"NEEDS_REVIEW");assert.equal(bookingRow.paymentStatus,"PAID");assert.match(r.detail??"",/provenance/);
});

 test("contradictory Stripe refund envelope cannot mark a live refund verified",async()=>{
  reset();await payments.receiveStripeEvent(stripeEvent("evt_charge","checkout.session.completed",paidSession()));
  const event={id:"evt_wrong_mode",type:"charge.refunded",livemode:false,data:{object:{payment_intent:"pi_fixture",refunded:true,amount:24999,amount_refunded:24999,currency:"zar",livemode:true}}};
  const r=await payments.receiveStripeEvent(event as never);assert.equal(r.status,"NEEDS_REVIEW");assert.equal(bookingRow.paymentStatus,"PAID");
 });
