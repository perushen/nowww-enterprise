import assert from "node:assert/strict";
import test from "node:test";

/**
 * Paystack, where reward credit and a cancellation meet a checkout.
 *
 *  - Paid after cancellation, on an order that had credit applied: cancelling
 *    hands the credit back and zeroes creditAppliedCents, so the booking then
 *    says the full order is due. The customer paid the reduced amount on the
 *    still-open Paystack page, validation called it a mismatch, and the money
 *    was neither settled nor refunded.
 *  - Credit applied while the checkout was opening: the provider was asked for
 *    the full order while the booking expected total - credit.
 *
 * Isolated: no database, no provider.
 */
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_isolated", PAYSTACK_LIVE_ENABLED: "false", NEXT_PUBLIC_APP_URL: "https://nowww.co.za",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
delete process.env.STRIPE_SECRET_KEY;

type Row = Record<string, unknown>;

let booking: Row;
let attempt: Row | null;
let transaction: Row & { reference: string };
let calls: Array<{ path: string; body?: Row }>;
let paymentEvents: Row[];
let events: Row[];
let ledgerRows: Row[] = [];
let afterFirstRead: (() => void) | null;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some((w) => matches(row, w));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return row[key] !== op.not;
      return true;
    }
    return row[key] === value;
  });
}

const db: Row = {
  booking: {
    findUnique: async () => {
      const copy = structuredClone(booking);
      const hook = afterFirstRead;
      afterFirstRead = null;
      hook?.();
      return copy;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (!matches(booking, where)) return { count: 0 };
      Object.assign(booking, data);
      return { count: 1 };
    },
  },
  paystackAttempt: {
    findUnique: async ({ where, include }: { where: Row; include?: Row }) =>
      attempt && matches(attempt, where) ? { ...structuredClone(attempt), ...(include?.booking ? { booking: structuredClone(booking) } : {}) } : null,
    create: async ({ data }: { data: Row }) => {
      if (attempt) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      attempt = { id: "attempt", createdAt: new Date(), refundStatus: null, refundId: null, transactionId: null, checkoutUrl: null, status: "INITIALIZING", ...data };
      return structuredClone(attempt);
    },
    update: async ({ data }: { data: Row }) => { Object.assign(attempt!, data); return structuredClone(attempt); },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (!attempt || !matches(attempt, where)) return { count: 0 };
      Object.assign(attempt, data);
      return { count: 1 };
    },
  },
  paymentEvent: {
    upsert: async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
      const old = paymentEvents.find((e) => e.providerEventId === where.providerEventId);
      if (old) Object.assign(old, update); else paymentEvents.push({ ...create });
      return old ?? create;
    },
    updateMany: async () => ({ count: 0 }),
  },
  bookingEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data; }, findFirst: async ({where}:{where:Row}) => events.find(e => e.event === where.event) ?? null },
  ledgerEntry: { findMany: async ({where}:{where:Row}) => ledgerRows.filter(row => (!where.account || row.account===where.account) && (!where.entryType || row.entryType===where.entryType) && ((where.reference as {contains?:string})?.contains ? String(row.reference).includes((where.reference as {contains:string}).contains) : !String(row.reference).endsWith(":reversal"))), findUnique: async ({where}:{where:Row}) => ledgerRows.find(row=>row.reference===where.reference)??null, createMany: async ({data}:{data:Row[]}) => { const fresh=data.filter(row=>!ledgerRows.some(old=>old.reference===row.reference)); ledgerRows.push(...fresh);return {count:fresh.length}; } },
  rewardEntry: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  inventoryReservation: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  partialAdjustment: { findFirst: async () => null, findMany: async () => [] },
  vendor: { findUnique: async () => null },
  notification: { create: async () => ({}), upsert: async ({ create }: { create: Row }) => create, createMany: async () => ({ count: 0 }) },
  pushDevice: { findMany: async () => [] },
  driver: { findMany: async () => [] },
};
db.$queryRaw = async () => [];
db.$transaction = async (fn: (tx: Row) => unknown) => fn(db);
Object.assign(globalThis, { prisma: db });

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const path = url.pathname + url.search;
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ path, body });
  let data: unknown;
  if (path === "/transaction/initialize") data = { authorization_url: "https://checkout.paystack.com/isolated", reference: body.reference };
  else if (path.startsWith("/transaction/verify/")) data = transaction;
  else if (path === "/refund") data = { id: 456, transaction: 123, status: "processed", amount: body.amount, currency: "ZAR", domain: "test" };
  else if (path.startsWith("/refund?")) data = [];
  else throw new Error(`Unexpected provider request ${path}`);
  return new Response(JSON.stringify({ status: true, data }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

const payments = await import("../lib/paystack-payments");

function reset() {
  ledgerRows = [];
  booking = {
    id: "booking", userId: "customer", type: "GROCERY", status: "PENDING", paymentStatus: "UNPAID",
    paymentProvider: null, stripeSessionId: null, stripePaymentIntentId: null, total: 250, totalCents: 25_000,
    creditAppliedCents: 0, currency: "zar", vendor: null, vendorId: null, user: { email: "buyer@example.invalid" },
    orderLines: [], aiAgentLog: {}, dispatchReady: false,
  };
  attempt = null;
  calls = [];
  paymentEvents = [];
  events = [];
  afterFirstRead = null;
  transaction = {
    id: 123, reference: payments.paystackReference("booking", "test"), status: "success", amount: 20_000,
    currency: "ZAR", domain: "test", metadata: { bookingId: "booking", userId: "customer" },
  };
}

/** Historical claim only; Paystack initiation is retired. */
function seedHistoricalAttempt() {
 const charged = Number(booking.totalCents)-Number(booking.creditAppliedCents);
 booking.paymentProvider="paystack";
 booking.paymentStatus="PENDING";
 attempt={id:"attempt",bookingId:"booking",reference:transaction.reference,amountCents:charged,
   currency:"ZAR",mode:"test",status:"PENDING",createdAt:new Date(Date.now()-120000),
   transactionId:null,refundId:null,refundStatus:null,checkoutUrl:"https://checkout.paystack.com/historical"};
}

/** What the cancel route does to an unpaid order that had credit on it. */
function cancelUnpaidWithCredit() {
  booking.status = "CANCELLED";
  booking.creditAppliedCents = 0;
}

const refundPosts = () => calls.filter((c) => c.path === "/refund");

test("paid after cancellation with credit applied: the amount paid is refunded, once", async () => {
  reset();
  booking.creditAppliedCents = 5_000;
  seedHistoricalAttempt();
  assert.equal(attempt!.amountCents, 20_000, "checkout opened for total minus credit");
  cancelUnpaidWithCredit();

  const result = await payments.confirmPaystackPayment(transaction.reference);
  assert.equal(result.paymentStatus, "paid");
  assert.equal(refundPosts().length, 1);
  assert.equal(refundPosts()[0].body?.amount, 20_000, "exactly what the customer paid goes back");
  assert.equal(booking.status, "CANCELLED", "never reopened for fulfilment");
  assert.equal(booking.paymentStatus, "REFUNDED");
  assert.ok(events.some((e) => e.event === "REFUND_REQUESTED"));
  assert.equal(paymentEvents.some((e) => e.status === "NEEDS_REVIEW"), false, "not mistaken for a mismatch");

  // A webhook replay of the same charge asks for nothing more.
  await payments.confirmPaystackPayment(transaction.reference);
  assert.equal(refundPosts().length, 1);
});

test("on a cancelled order, an amount other than the attempt's still goes to review", async () => {
  reset();
  booking.creditAppliedCents = 5_000;
  seedHistoricalAttempt();
  cancelUnpaidWithCredit();
  transaction.amount = 25_000;

  await assert.rejects(payments.confirmPaystackPayment(transaction.reference), /does not match/);
  assert.equal(booking.paymentStatus, "PENDING");
  assert.equal(refundPosts().length, 0);
  assert.equal(paymentEvents[0]?.status, "NEEDS_REVIEW");
});

test("on an open order, the amount due is still what is checked", async () => {
  reset();
  booking.creditAppliedCents = 5_000;
  seedHistoricalAttempt();
  // The relaxation is for cancelled orders only.
  booking.creditAppliedCents = 0;
  await assert.rejects(payments.confirmPaystackPayment(transaction.reference), /does not match/);
  assert.equal(booking.paymentStatus, "PENDING");
});

test("retired Paystack checkout ignores configuration and cannot initialize", async () => {
  reset();
  process.env.PAYSTACK_TRANSFERS_ENABLED="true";
  await assert.rejects(payments.createPaystackCheckout("booking"),/retired/i);
  assert.equal(calls.length,0);
  assert.equal(attempt,null);
  assert.equal(booking.paymentStatus,"UNPAID");
  assert.equal(booking.paymentProvider,null);
});
