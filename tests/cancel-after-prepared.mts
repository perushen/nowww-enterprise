import assert from "node:assert/strict";
import test from "node:test";

/**
 * Owner decision: once the store has started on an order (preparing or
 * ready), or a General has taken it, the customer cannot cancel it straight to
 * a full refund; it goes to an operator, who still can. Found in the payments
 * and dispatch review: a READY delivery cancelled to CANCELLED/REFUNDED with
 * the store's goods reversed, while the same stage on a collection was refused.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const users: Record<string, Row> = {
  customer: { id: "customer", email: "c@test.invalid", name: "C", phone: "+27820000000", role: "USER", supabaseId: null },
  operator: { id: "operator", email: "o@test.invalid", name: "O", phone: "+27820000001", role: "ADMIN", supabaseId: null },
};
let booking: Row;
let cancelled = 0;
const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null },
  booking: {
    findUnique: async () => ({ ...booking }),
    updateMany: async () => { cancelled++; return { count: 1 }; },
  },
  driver: { findUnique: async () => null, update: async () => ({}) },
};
const harmless = new Proxy({}, { get: (_t, key: string) => async () => (key === "findMany" ? [] : key === "updateMany" || key === "createMany" ? { count: 0 } : null) });
const db: Row = new Proxy(specific, { get: (target, key: string) => (key in target ? target[key] : harmless) });
Object.assign(globalThis, { prisma: new Proxy(db, { get: (target, key: string) => (key === "$transaction" ? async (fn: (tx: unknown) => unknown) => fn(db) : (target as Row)[key]) }) });

const cancel = await import("../app/api/bookings/[id]/cancel/route");
const post = (who: string) => cancel.POST(
  new Request("https://nowww.invalid/api/bookings/b1/cancel", { method: "POST", headers: { "x-nowww-user-id": who } }),
  { params: Promise.resolve({ id: "b1" }) },
);
const order = (over: Row) => ({
  id: "b1", userId: "customer", status: "PENDING", driverId: null, paymentStatus: "UNPAID",
  creditAppliedCents: 0, type: "GROCERY", stripeSessionId: null, vendorId: "v1", merchantStatus: "PENDING", ...over,
});

for (const [label, over] of [
  ["the store is preparing it", { merchantStatus: "PREPARING" }],
  ["it is ready for the General", { merchantStatus: "READY" }],
  ["a General has taken it", { merchantStatus: "READY", status: "ASSIGNED", driverId: "drv" }],
] as const) {
  test(`a customer cannot cancel a store order when ${label}`, async () => {
    booking = order(over); cancelled = 0;
    const res = await post("customer");
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /Contact support/);
    assert.equal(cancelled, 0, "the order was cancelled anyway");
  });
}

test("an operator can still cancel it", async () => {
  booking = order({ merchantStatus: "READY" }); cancelled = 0;
  const res = await post("operator");
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal(cancelled, 1);
});

test("before the store starts, the customer can cancel", async () => {
  booking = order({ merchantStatus: "PENDING" }); cancelled = 0;
  assert.equal((await post("customer")).status, 200);
});

test("a ride is not affected", async () => {
  booking = order({ vendorId: null, merchantStatus: null, type: "RIDE", status: "ASSIGNED", driverId: "drv" }); cancelled = 0;
  assert.equal((await post("customer")).status, 200);
});

test("the order pages offer no direct electronic cancellation once the store has started", async () => {
  const { readFileSync } = await import("node:fs");
  for (const path of ["../app/track/[id]/page.tsx", "../mobile/app/track.tsx"]) {
    const page = readFileSync(new URL(path, import.meta.url), "utf8");
    const guard = /const canCancel = ([^;]+);/.exec(page)?.[1] ?? "";
    assert.match(guard, /\["PENDING", "ASSIGNED"\]\.includes\(booking\.status\)/, path);
    if (path.startsWith("../app/")) {
      // Live cash can be cancelled through its separate pre-pickup workflow;
      // electronic payments still obey the started-store guard.
      assert.match(guard, /!booking\.cashRehearsal/);
      assert.match(guard, /&& \(booking\.cashLive \|\| !storeStarted\)$/);
      assert.match(page, /booking\.cashLive\s*\?\s*"\/api\/cash-live\/fulfilment"/);
    } else assert.match(guard, /&& !storeStarted$/);
  }
});

const postWith = (who: string, body: unknown) => cancel.POST(
  new Request("https://nowww.invalid/api/bookings/b1/cancel", { method: "POST", headers: { "x-nowww-user-id": who, "content-type": "application/json" }, body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: "b1" }) },
);

test("an operator can end a trip stuck after pickup, with a reason", async () => {
  // Nothing could cancel an IN_PROGRESS or ARRIVED order: it sat paid forever
  // and kept the General BUSY (payments and dispatch review, F7).
  for (const status of ["IN_PROGRESS", "ARRIVED"]) {
    booking = order({ status, merchantStatus: "READY", driverId: "drv", paymentStatus: "UNPAID" }); cancelled = 0;
    assert.equal((await postWith("operator", {})).status, 400, `${status} without a reason`);
    assert.equal(cancelled, 0);
    const res = await postWith("operator", { reason: "General unreachable for an hour" });
    assert.equal(res.status, 200, `${status}: ${JSON.stringify(await res.clone().json())}`);
    assert.equal(cancelled, 1);
  }
});

test("a customer still cannot cancel a trip under way", async () => {
  booking = order({ status: "IN_PROGRESS", merchantStatus: "READY", driverId: "drv" }); cancelled = 0;
  assert.equal((await postWith("customer", { reason: "changed my mind" })).status, 409);
  assert.equal(cancelled, 0);
});
