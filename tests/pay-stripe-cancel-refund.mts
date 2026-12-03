import assert from "node:assert/strict";
import test from "node:test";

/**
 * A Stripe payment that lands on a cancelled order is given back.
 *
 * Two holes, both reproduced against a real database before they were closed:
 *
 *  - A cancellation arriving while POST /api/checkout was creating the Stripe
 *    session: the session was still saved onto the CANCELLED order and its URL
 *    handed to the customer.
 *  - Paying such a session settled the cancelled order as PAID and nothing ever
 *    refunded it -- not the webhook, not the recovery sweep, which only retries
 *    refunds that were asked for.
 *
 * And the credit race: credit applied while checkout was opening made the
 * session charge the full order while the booking expected total - credit.
 *
 * Isolated: no database, no provider.
 */
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", STRIPE_SECRET_KEY: "sk_test_isolated",
  PAYMENT_PROVIDER: "stripe", NEXT_PUBLIC_APP_URL: "https://nowww.co.za",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

let booking: Row;
let events: Row[];
let paymentEvents: Map<string, Row>;
/** Every call the provider received, in order, interleaved with audit events. */
let trail: string[];
let refundCalls: Row[];
let expired: string[];
let ledgerEntries: Row[];
let refundOutcome: "succeeded" | "pending" | "throw";
/** Runs inside sessions.create, i.e. while the provider round trip is in flight. */
let duringCreate: (() => void) | null;
/** Runs after the checkout's first read of the booking. */
let afterFirstRead: (() => void) | null;

function reset() {
  booking = {
    id: "booking", userId: "customer", type: "GROCERY", status: "PENDING",
    paymentStatus: "UNPAID", paymentProvider: null, total: 250, totalCents: 25_000,
    creditAppliedCents: 0, currency: "zar", stripeSessionId: null, stripePaymentIntentId: null,
    vendorId: null, vendor: null, dispatchReady: false, dispatchOpenedAt: null,
    aiAgentLog: null, orderLines: [], user: { email: "buyer@example.invalid" },
  };
  events = [];
  paymentEvents = new Map();
  trail = [];
  refundCalls = [];
  expired = [];
  ledgerEntries = [];
  refundOutcome = "succeeded";
  duringCreate = null;
  afterFirstRead = null;
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some((w) => matches(row, w));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      return true;
    }
    return row[key] === value;
  });
}

const db = {
  booking: {
    findUnique: async () => {
      const copy = structuredClone(booking);
      const hook = afterFirstRead;
      afterFirstRead = null;
      hook?.();
      return copy;
    },
    findFirst: async ({ where }: { where: Row }) => (matches(booking, where) ? structuredClone(booking) : null),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (!matches(booking, where)) return { count: 0 };
      Object.assign(booking, data);
      return { count: 1 };
    },
  },
  bookingEvent: {
    create: async ({ data }: { data: Row }) => { events.push(data); trail.push(`event:${data.event}`); return data; },
    findFirst: async ({ where }: { where: Row }) => events.find(e => matches(e, where)) ?? null,
  },
  paymentEvent: {
    create: async ({ data }: { data: Row }) => {
      const key = String(data.providerEventId);
      if (paymentEvents.has(key)) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      paymentEvents.set(key, { ...data });
      return data;
    },
    findUnique: async ({ where }: { where: Row }) => paymentEvents.get(String(where.providerEventId)) ?? null,
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const row = paymentEvents.get(String(where.providerEventId))!;
      Object.assign(row, data);
      return row;
    },
  },
  ledgerEntry: {
    createMany: async ({ data }: { data: Row[] }) => { const rows = data.filter(row => !ledgerEntries.some(existing => existing.reference === row.reference)); ledgerEntries.push(...rows); return { count: rows.length }; },
    findUnique: async ({ where }: { where: Row }) => ledgerEntries.find(row => matches(row, where)) ?? null,
    findMany: async ({ where }: { where: Row }) => ledgerEntries.filter(row => (!where.account || row.account === where.account) && (!where.entryType || row.entryType === where.entryType) && (typeof (where.reference as { contains?: string } | undefined)?.contains === "string" ? String(row.reference).includes((where.reference as { contains: string }).contains) : !String(row.reference).endsWith(":reversal"))),
  },
  rewardEntry: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  inventoryReservation: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  partialAdjustment: { findFirst: async () => null, findMany: async () => [] },
  vendor: { findUnique: async () => null },
  driver: { findMany: async () => [] },
  notification: { create: async () => ({}), upsert: async ({ create }: { create: Row }) => create, createMany: async () => ({ count: 0 }) },
  pushDevice: { findMany: async () => [] },
  user: { findMany: async () => [] },
};
Object.assign(db, { $queryRaw: async () => [], $transaction: async (work: (tx: typeof db) => Promise<unknown>) => work(db) });
Object.assign(globalThis, { prisma: db });

Object.assign(globalThis, {
  stripe: {
    checkout: {
      sessions: {
        create: async (params: { line_items: Array<{ price_data: { unit_amount: number; currency: string } }>; metadata: Row }) => {
          trail.push("provider:session.create");
          duringCreate?.();
          return {
            id: "cs_new", url: "https://checkout.stripe.com/c/pay/cs_new", status: "open", payment_status: "unpaid",
            amount_total: params.line_items[0].price_data.unit_amount, currency: params.line_items[0].price_data.currency,
            metadata: params.metadata, livemode: false,
          };
        },
        retrieve: async () => { throw new Error("not expected"); },
        expire: async (id: string) => { trail.push("provider:session.expire"); expired.push(id); return { id, status: "expired" }; },
      },
    },
    refunds: {
      create: async (params: Row, options?: { idempotencyKey?: string }) => {
        trail.push("provider:refund.create");
        refundCalls.push({ ...params, idempotencyKey: options?.idempotencyKey });
        if (refundOutcome === "throw") throw new Error("Provider unavailable");
        return { id: "re_1", status: refundOutcome, amount: 25_000, currency: "zar", payment_intent: params.payment_intent };
      },
      retrieve: async () => ({ id: "re_1", status: refundOutcome, amount: 25_000, currency: "zar", payment_intent: "pi_paid" }),
    },
  },
});

const payments = await import("../lib/payments");

const paidSession = () => ({
  id: "cs_new", status: "complete", payment_status: "paid", amount_total: 25_000, currency: "zar",
  payment_intent: "pi_paid", metadata: { bookingId: "booking", userId: "customer" }, livemode: false,
});
const completed = (id: string) => ({ id, type: "checkout.session.completed", data: { object: paidSession() } }) as never;

test("a session paid after the order was cancelled is refunded exactly once", async () => {
  reset();
  Object.assign(booking, { status: "CANCELLED", paymentStatus: "PENDING", paymentProvider: "stripe", stripeSessionId: "cs_new" });
  events.push({ bookingId: "booking", event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: "customer", metadata: { sessionId: "cs_new", amountCents: 25_000, currency: "zar" } });

  const outcome = await payments.receiveStripeEvent(completed("evt_1"));
  assert.equal(outcome.status, "PROCESSED");
  assert.equal(refundCalls.length, 1, "the provider was asked for one refund");
  assert.equal(refundCalls[0].payment_intent, "pi_paid");
  assert.equal(booking.paymentStatus, "REFUNDED");
  assert.equal(booking.status, "CANCELLED");
  // The request is on record before the provider is asked, so a provider
  // failure is still something the recovery sweep can find.
  assert.ok(trail.indexOf("event:REFUND_REQUESTED") > -1);
  assert.ok(trail.indexOf("event:REFUND_REQUESTED") < trail.indexOf("provider:refund.create"));
  assert.equal(events.filter((e) => e.event === "REFUND_REQUESTED").length, 1);
  assert.equal(events.filter((e) => e.event === "REFUND_SUCCEEDED").length, 1);

  // A replay, a second event for the same session, and the success page all
  // arriving afterwards ask for nothing more.
  await payments.receiveStripeEvent(completed("evt_1"));
  await payments.receiveStripeEvent(completed("evt_2"));
  await payments.markBookingPaid({ bookingId: "booking", stripeSessionId: "cs_new", stripePaymentIntentId: "pi_paid", mode: "stripe" });
  assert.equal(refundCalls.length, 1);
  assert.equal(events.filter((e) => e.event === "REFUND_REQUESTED").length, 1);
});

test("if the provider refuses the refund, the request is left where the sweep retries it", async () => {
  reset();
  refundOutcome = "throw";
  Object.assign(booking, { status: "CANCELLED", paymentStatus: "PENDING", paymentProvider: "stripe", stripeSessionId: "cs_new" });
  events.push({ bookingId: "booking", event: "PAYMENT_INITIATED", actorType: "CUSTOMER", actorId: "customer", metadata: { sessionId: "cs_new", amountCents: 25_000, currency: "zar" } });

  await payments.receiveStripeEvent(completed("evt_3"));
  assert.equal(refundCalls.length, 1);
  assert.equal(booking.paymentStatus, "PAID", "not refunded is not reported as refunded");
  const names = events.map((e) => e.event);
  // Exactly what retryStuckRefunds selects: CANCELLED, PAID, a REFUND_REQUESTED
  // and no REFUND_SUCCEEDED.
  assert.ok(names.includes("REFUND_REQUESTED"));
  assert.ok(names.includes("REFUND_FAILED"));
  assert.ok(!names.includes("REFUND_SUCCEEDED"));
});

test("a live order paid normally asks for no refund", async () => {
  reset();
  Object.assign(booking, { paymentStatus: "PENDING", paymentProvider: "stripe", stripeSessionId: "cs_new" });
  await payments.receiveStripeEvent(completed("evt_4"));
  assert.equal(booking.paymentStatus, "PAID");
  assert.equal(refundCalls.length, 0);
});

test("a cancellation during session creation expires the session and the checkout fails", async () => {
  reset();
  duringCreate = () => { booking.status = "CANCELLED"; };

  await assert.rejects(payments.createStripeCheckout("booking"), /changed while checkout was opening/);
  assert.deepEqual(expired, ["cs_new"], "the session nobody should pay is expired");
  assert.equal(booking.stripeSessionId, null, "the session is not saved onto the cancelled order");
});

test("a checkout nothing interrupted is saved and nothing is expired", async () => {
  reset();
  const { session, reused } = await payments.createStripeCheckout("booking");
  assert.equal(reused, false);
  assert.equal(session.id, "cs_new");
  assert.equal(booking.stripeSessionId, "cs_new");
  assert.deepEqual(expired, []);
});

test("credit applied while checkout is opening fails the claim instead of overcharging", async () => {
  reset();
  // The checkout reads the order with no credit; the credit lands before the claim.
  afterFirstRead = () => { booking.creditAppliedCents = 5_000; };

  await assert.rejects(payments.createStripeCheckout("booking"), /Order changed/);
  assert.equal(trail.includes("provider:session.create"), false, "no session was opened for the stale amount");
  assert.equal(booking.paymentStatus, "UNPAID");
  assert.equal(booking.paymentProvider, null);

  // Trying again charges what is now due.
  const { session } = await payments.createStripeCheckout("booking");
  assert.equal(session.amount_total, 20_000);
});

test("checkout answers an order that changed underneath it with 409, not a provider outage", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../app/api/checkout/route.ts", import.meta.url), "utf8");
  assert.match(route, /\^Order changed\|changed while checkout was opening\/\.test\(message\)\s*\?\s*409/);
});
