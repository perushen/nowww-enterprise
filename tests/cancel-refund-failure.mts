import assert from "node:assert/strict";
import test from "node:test";

/**
 * A refund request that fails must not stop the cancellation being finished.
 *
 * By the time the cancel route asks for a refund the order is already
 * CANCELLED. A throw from the refund request used to abort the rest of the
 * route: the chat stayed open, the General kept driving to a cancelled job and
 * nobody was told. The failure is now recorded and everything after it runs.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const notified: Row[] = [];
const events: Row[] = [];
let chatsClosed = 0;
const paid: Row = {
  id: "b1", userId: "customer", status: "ASSIGNED", driverId: "drv", paymentStatus: "PAID",
  paymentProvider: "paystack", stripePaymentIntentId: null, creditAppliedCents: 0,
  type: "GROCERY", stripeSessionId: null, aiAgentLog: null,
};
let booking: Row = { ...paid };

const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "customer" ? { id: "customer", email: "c@test.invalid", name: "C", phone: "+27820000000", role: "USER", supabaseId: null } : null) },
  booking: { findUnique: async () => ({ ...booking }), updateMany: async () => ({ count: 1 }) },
  pushDevice: { findMany: async () => [] },
  inventoryReservation: { findMany: async () => [] },
  driver: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "drv" ? { userId: "general" } : null), update: async () => ({ userId: "general", approvalStatus: "APPROVED" }) },
  onboardingDocument: { findMany: async () => [] },
  // No verified Paystack payment on file: requestPaystackRefund throws, as it
  // would for any reason the provider cannot be asked.
  paystackAttempt: { findUnique: async () => null },
  bookingEvent: { create: async ({ data }: { data: Row }) => { events.push(data); return data; } },
  conversation: { findMany: async () => { chatsClosed++; return []; } },
  notification: {
    create: async ({ data }: { data: Row }) => { notified.push(data); return { id: "n" + notified.length, ...data }; },
    createMany: async ({ data }: { data: Row[] }) => { notified.push(...data); return { count: data.length }; },
  },
};
// Everything else answers harmlessly, as in tests/cancel-notifies-general.mts.
const harmless = new Proxy({}, { get: () => async () => null });
const db: Row = new Proxy(specific, { get: (target, key: string) => (key in target ? target[key] : harmless) });
Object.assign(globalThis, { prisma: new Proxy(db, { get: (target, key: string) => (key === "$transaction" ? async (fn: (tx: unknown) => unknown) => fn(db) : (target as Row)[key]) }) });

const cancel = await import("../app/api/bookings/[id]/cancel/route");
const post = () => cancel.POST(
  new Request("https://nowww.invalid/api/bookings/b1/cancel", { method: "POST", headers: { "x-nowww-user-id": "customer" } }),
  { params: Promise.resolve({ id: "b1" }) },
);

for (const [provider, over] of [["paystack", {}], ["stripe", { paymentProvider: "stripe", stripePaymentIntentId: null }]] as const) {
  test(`a failed ${provider} refund request still closes chats and tells everyone`, async () => {
    booking = { ...paid, ...over };
    notified.length = 0; events.length = 0; chatsClosed = 0;
    const res = await post();
    // Still a success: the order is cancelled, and the customer is told the
    // refund is being followed up rather than shown an error.
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.match(body.message, /cancelled/i);
    assert.match(body.message, /refund/i);

    const failed = events.find((e) => e.event === "REFUND_FAILED");
    assert.ok(failed, "the refund failure was not recorded");
    assert.equal(typeof (failed.metadata as Row)?.reason, "string");

    assert.equal(chatsClosed, 1, "the chat was left open");
    assert.equal(notified.filter((n) => n.userId === "general" && n.type === "JOB_CANCELLED").length, 1, "the General was not told");
    const toCustomer = notified.find((n) => n.userId === "customer" && n.type === "BOOKING_CANCELLED");
    assert.ok(toCustomer, "the customer was not told");
    // A paid order's cancellation mentions the refund, and never claims it has arrived.
    assert.match(String(toCustomer.body), /refund/i);
    assert.doesNotMatch(String(toCustomer.body), /refunded|has arrived|in your account/i);
  });
}

test("an unpaid cancellation does not mention a refund", async () => {
  booking = { ...paid, paymentStatus: "UNPAID", paymentProvider: null };
  notified.length = 0; events.length = 0;
  const res = await post();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).message, undefined);
  assert.ok(!events.some((e) => e.event === "REFUND_FAILED"));
  const toCustomer = notified.find((n) => n.userId === "customer" && n.type === "BOOKING_CANCELLED");
  assert.ok(toCustomer);
  assert.doesNotMatch(String(toCustomer.body), /refund/i);
});
