import assert from "node:assert/strict";
import test from "node:test";

/**
 * Two things that made the operator's payments screen say the wrong thing.
 *
 *  - The amount check compared the settled amount with the order's full value,
 *    so every order paid partly with reward credit was listed as a mismatch.
 *  - A refund the provider still reports as pending added a REFUND_REQUESTED
 *    and a REFUND_FAILED on every recovery sweep, forever.
 *
 * Isolated: no database, no provider.
 */
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", STRIPE_SECRET_KEY: "sk_test_isolated",
  NOWWW_DISPATCH_MAX_SECONDS: "600", NOWWW_MERCHANT_RESPONSE_SECONDS: "600",
});
delete process.env.ADMIN_REQUIRE_AUTH;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
delete process.env.PAYMENT_PROVIDER;
delete process.env.PAYSTACK_SECRET_KEY;
delete process.env.PAYSTACK_TRANSFERS_ENABLED;

type Row = Record<string, unknown>;

let paidBookings: Row[] = [];
let bookings: Row[] = [];
let events: Row[] = [];
let refundCalls = 0;
let refundOutcome: "pending" | "throw" | "succeeded" = "pending";

/** Anything the sweep touches that this suite is not about answers "nothing". */
const inert = {
  findMany: async () => [], findFirst: async () => null, findUnique: async () => null, count: async () => 0,
  updateMany: async () => ({ count: 0 }), update: async () => ({}), upsert: async () => ({}),
  create: async () => ({}), createMany: async () => ({ count: 0 }), deleteMany: async () => ({ count: 0 }),
};

const models: Record<string, unknown> = {
  booking: {
    ...inert,
    findMany: async ({ where }: { where: Row }) => {
      if (where.paymentStatus === "PAID" && !where.status) return structuredClone(paidBookings);
      // The refund retry: cancelled, paid, asked for, never confirmed.
      if (where.status === "CANCELLED" && where.paymentStatus === "PAID" && where.events) {
        return structuredClone(bookings.filter((b) => b.status === "CANCELLED" && b.paymentStatus === "PAID" &&
          events.some((e) => e.bookingId === b.id && e.event === "REFUND_REQUESTED") &&
          !events.some((e) => e.bookingId === b.id && e.event === "REFUND_SUCCEEDED")));
      }
      return [];
    },
    findUnique: async ({ where }: { where: Row }) => structuredClone(bookings.find((b) => b.id === where.id) ?? null),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const hit = bookings.filter((b) => b.id === where.id && (!where.paymentStatus || (typeof where.paymentStatus === "string" ? b.paymentStatus === where.paymentStatus : (where.paymentStatus as {in:string[]}).in.includes(String(b.paymentStatus)))));
      hit.forEach((b) => Object.assign(b, data));
      return { count: hit.length };
    },
  },
  bookingEvent: {
    ...inert,
    create: async ({ data }: { data: Row }) => { events.push({ ...data }); return data; },
    findFirst: async ({ where }: { where: Row }) => {
      const names = (where.event as { in?: string[] } | undefined)?.in;
      const matching = events.filter((e) => e.bookingId === where.bookingId && (typeof where.event === "string" ? e.event === where.event : !names || names.includes(String(e.event))));
      // Newest first. Stored as JSON, so key order is not preserved: reversed
      // here to prove the comparison does not depend on it.
      const last = matching.at(-1);
      if (!last) return null;
      const meta = last.metadata as Row | undefined;
      return { ...last, metadata: meta ? Object.fromEntries(Object.entries(meta).reverse()) : null };
    },
  },
};
const refundDb = new Proxy(models, { get: (t, k: string) => t[k] ?? inert });
models.$queryRaw = async () => [];
models.$transaction = async (work: (tx: typeof refundDb) => Promise<unknown>) => work(refundDb);
models.ledgerEntry = { ...inert, findUnique: async ({where}:{where:Row}) => { const row=bookings.find(b=>`${b.id}:charge`===where.reference);return row?{amountCents:row.totalCents}:null; } };
Object.assign(globalThis, { prisma: refundDb });

Object.assign(globalThis, {
  stripe: {
    refunds: {
      create: async (params: {payment_intent:string}) => {
        refundCalls++;
        if (refundOutcome === "throw") throw new Error("Provider unavailable");
        const booking=bookings.find(row=>row.stripePaymentIntentId===params.payment_intent)!;
        return { id: "re_1", status: refundOutcome, amount: booking.totalCents, currency: booking.currency, payment_intent: params.payment_intent };
      },
      retrieve: async (id:string) => {
        refundCalls++;
        if(refundOutcome==="throw")throw new Error("Provider unavailable");
        const booking=bookings.find(row=>(row.aiAgentLog as {refund?:{id?:string}}|null)?.refund?.id===id)!;
        return {id,status:refundOutcome,amount:booking.totalCents,currency:booking.currency,payment_intent:booking.stripePaymentIntentId};
      },
    },
  },
});

const route = await import("../app/api/admin/payments/route");
const recovery = await import("../lib/recovery");

function paid(id: string, settledCents: number): Row {
  return {
    id, total: 250, totalCents: 25_000, creditAppliedCents: 5_000, currency: "zar", type: "GROCERY",
    createdAt: new Date(), paymentProvider: "paystack", stripeSessionId: null, status: "PENDING",
    paymentEvents: [{ id: `pe-${id}`, status: "PROCESSED", amountCents: settledCents, currency: "zar" }],
    ledgerEntries: [{ amountCents: 0, entryType: "CHARGE" }],
    orderLines: [{ lineTotalCents: 20_000 }],
  };
}

test("an order paid partly with credit is checked against what was due, not what it was worth", async () => {
  paidBookings = [paid("credit-paid", 20_000), paid("overcharged", 25_000)];
  const res = await route.GET(new Request("https://nowww.invalid/api/admin/payments"));
  assert.equal(res.status, 200);
  const { bookings: found } = await res.json();
  const ids = found.amountMismatches.map((m: Row) => m.bookingId);
  assert.deepEqual(ids, ["overcharged"], "R200 charged on a R250 order with R50 credit is correct");
  assert.equal(found.amountMismatches[0].expectedCents, 20_000);
  assert.equal(found.amountMismatches[0].eventCents, 25_000);
});

const names = (id: string) => events.filter((e) => e.bookingId === id).map((e) => String(e.event));
const count = (id: string, name: string) => names(id).filter((n) => n === name).length;

test("a refund still pending at the provider is retried every sweep but recorded once", async () => {
  paidBookings = [];
  bookings = [{
    id: "owed", userId: "customer", status: "CANCELLED", paymentStatus: "PAID", paymentProvider: "stripe",
    stripePaymentIntentId: "pi_owed", lifecycleUpdatedAt: new Date(), total:120,totalCents:12000,currency:"zar",orderLines:[],
  }];
  events = [{ bookingId: "owed", event: "REFUND_REQUESTED", actorType: "CUSTOMER", metadata: { reason: "cancellation" } }];
  refundCalls = 0;
  refundOutcome = "pending";

  for (let i = 0; i < 3; i++) {
    const sweep = await recovery.runRecoverySweep();
    assert.equal(sweep.refundsRetried, 1, "the retry still happens");
  }
  assert.equal(refundCalls, 3, "the provider is asked every sweep");
  assert.equal(count("owed", "REFUND_REQUESTED"), 1, "the request is not re-recorded by the sweep");
  assert.equal(count("owed", "REFUND_FAILED"), 1, "an unchanged pending answer is recorded once");

  // A different answer is a change of state, and is recorded.
  refundOutcome = "throw";
  await recovery.runRecoverySweep();
  await recovery.runRecoverySweep();
  assert.equal(count("owed", "REFUND_FAILED"), 2);
  assert.equal(events.at(-1)?.metadata && (events.at(-1)!.metadata as Row).error, "Provider unavailable");

  // And it can still recover.
  refundOutcome = "succeeded";
  const sweep = await recovery.runRecoverySweep();
  assert.equal(sweep.refundsRecovered, 1);
  assert.equal(bookings[0].paymentStatus, "REFUNDED");
  assert.equal(count("owed", "REFUND_SUCCEEDED"), 1);
});

test("a first refund request outside the sweep is still recorded in full", async () => {
  bookings = [{
    id: "fresh", userId: "customer", status: "CANCELLED", paymentStatus: "PAID", paymentProvider: "stripe",
    stripePaymentIntentId: "pi_fresh", lifecycleUpdatedAt: new Date(), total:120,totalCents:12000,currency:"zar",orderLines:[],
  }];
  events = [];
  refundOutcome = "pending";
  await recovery.requestRefund("fresh", "pi_fresh", "dispatch failure");
  await recovery.requestRefund("fresh", "pi_fresh", "dispatch failure");
  // Not a retry: every request and every answer is on record, as before.
  assert.equal(count("fresh", "REFUND_REQUESTED"), 2);
  assert.equal(count("fresh", "REFUND_FAILED"), 2);
});
