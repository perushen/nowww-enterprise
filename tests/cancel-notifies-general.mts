import assert from "node:assert/strict";
import test from "node:test";

/**
 * A customer cancelling an order a General has accepted tells that General.
 * The cancel route used to notify only the customer, so the job just vanished
 * from the General's screen while they were on their way to the store.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const notified: Row[] = [];
const booking: Row = { id: "b1", userId: "customer", status: "ASSIGNED", driverId: "drv", paymentStatus: "UNPAID", creditAppliedCents: 0, type: "GROCERY", stripeSessionId: null };

const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "customer" ? { id: "customer", email: "c@test.invalid", name: "C", phone: "+27820000000", role: "USER", supabaseId: null } : null) },
  booking: { findUnique: async () => ({ ...booking }), updateMany: async () => ({ count: 1 }) },
  pushDevice: { findMany: async () => [] },
  inventoryReservation: { findMany: async () => [] },
  driver: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "drv" ? { userId: "general" } : null), update: async () => ({ userId: "general", approvalStatus: "APPROVED" }) },
  onboardingDocument: { findMany: async () => [] },
  notification: {
    create: async ({ data }: { data: Row }) => { notified.push(data); return { id: "n" + notified.length, ...data }; },
    createMany: async ({ data }: { data: Row[] }) => { notified.push(...data); return { count: data.length }; },
  },
};
// Everything else the route touches on the way (events, chats, rate limits)
// answers harmlessly, so this test is about who is told and nothing more.
const harmless = new Proxy({}, { get: () => async () => null });
const db: Row = new Proxy(specific, { get: (target, key: string) => (key in target ? target[key] : harmless) });
Object.assign(globalThis, { prisma: new Proxy(db, { get: (target, key: string) => (key === "$transaction" ? async (fn: (tx: unknown) => unknown) => fn(db) : (target as Row)[key]) }) });

const cancel = await import("../app/api/bookings/[id]/cancel/route");

test("cancelling an accepted job tells the General who accepted it", async () => {
  const res = await cancel.POST(
    new Request("https://nowww.invalid/api/bookings/b1/cancel", { method: "POST", headers: { "x-nowww-user-id": "customer" } }),
    { params: Promise.resolve({ id: "b1" }) },
  );
  assert.equal(res.status, 200);
  const toGeneral = notified.filter((n) => n.userId === "general");
  assert.equal(toGeneral.length, 1, "the General was not told the job was cancelled");
  assert.equal(toGeneral[0].type, "JOB_CANCELLED");
});

test("a retry of a cancellation already made does not tell the General again", async () => {
  notified.length = 0;
  booking.status = "CANCELLED";
  try {
    const res = await cancel.POST(
      new Request("https://nowww.invalid/api/bookings/b1/cancel", { method: "POST", headers: { "x-nowww-user-id": "customer" } }),
      { params: Promise.resolve({ id: "b1" }) },
    );
    assert.equal(res.status, 200);
    assert.equal(notified.filter((n) => n.userId === "general").length, 0);
  } finally { booking.status = "ASSIGNED"; }
});
