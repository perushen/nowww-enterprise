import assert from "node:assert/strict";
import test from "node:test";

/**
 * "The store is taking longer than usual" on the tracking page.
 *
 * The recovery sweep already chases a store that has not started a paid order
 * inside its window. The customer, watching the order, was told nothing. The
 * order read now carries `merchantOverdue`, derived on the server from the same
 * window, so the page never has to know the window or trust its own clock.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_MERCHANT_RESPONSE_SECONDS: "600" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const base: Row = {
  id: "b1", userId: "customer", type: "GROCERY", status: "PENDING", paymentStatus: "PAID",
  merchantStatus: "PENDING", vendorId: "store", fulfillment: "delivery", paidAt: minutesAgo(30),
  driverId: null, otpCode: null, pickupCode: null,
};
let booking: Row = { ...base };

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => (where.id === "customer" ? { id: "customer", email: "c@test.invalid", name: "C", role: "USER", supabaseId: null } : null) },
    paymentEvent:{findMany:async()=>[]},
    booking: { findUnique: async () => ({ ...booking, user: { name: "C", email: "c@test.invalid", phone: null }, driver: null }) },
  },
});

const detail = await import("../app/api/bookings/[id]/route");
const read = async (over: Row) => {
  booking = { ...base, ...over };
  const res = await detail.GET(
    new Request("https://nowww.invalid/api/bookings/b1", { headers: { "x-nowww-user-id": "customer" } }),
    { params: Promise.resolve({ id: "b1" }) },
  );
  assert.equal(res.status, 200);
  return (await res.json()).booking.merchantOverdue;
};

test("a paid order the store has not started past its window is overdue", async () => {
  assert.equal(await read({}), true);
});

test("anything short of that is not", async () => {
  assert.equal(await read({ paidAt: minutesAgo(2) }), false, "still inside the window");
  assert.equal(await read({ merchantStatus: "PREPARING" }), false, "the store has started");
  assert.equal(await read({ paymentStatus: "PENDING", paidAt: null }), false, "not paid");
  assert.equal(await read({ status: "CANCELLED" }), false, "already cancelled");
  assert.equal(await read({ vendorId: null, merchantStatus: "NOT_REQUIRED" }), false, "no store involved");
});
