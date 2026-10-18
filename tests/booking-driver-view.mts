import assert from "node:assert/strict";
import test from "node:test";

/**
 * The assigned General reading an order (GET /api/bookings/[id]) gets what the
 * handover needs and the map, and nothing about payment or the customer's
 * account. The customer still sees their own order in full.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
const booking: Row = {
  id: "b1", userId: "customer", type: "GROCERY", status: "ASSIGNED", createdAt: new Date(), lifecycleUpdatedAt: new Date(),
  paymentStatus: "PAID", paymentProvider: "paystack", fulfillment: "delivery", vendorId: "v1", merchantStatus: "READY", paidAt: new Date(),
  pickup: { address: "FreshStop, Umkomaas", lat: -30.2, lng: 30.76 }, dropoff: { address: "12 Seaview Road, Umkomaas", lat: -30.204, lng: 30.801 },
  total: 540, totalCents: 54000, otpCode: "908172", pickupCode: "736251", otpVerified: false,
  stripeSessionId: "cs_secret", stripePaymentIntentId: "pi_secret", ozowReference: "oz_ref",
  aiAgentLog: { items: [{ name: "Milk", unitCents: 2000 }], sessionId: "cs_secret", route: { geometry: { coordinates: [[30.76, -30.2]] } } },
  user: { name: "Thandi Customer", email: "thandi@example.test", phone: "+27821112222" },
  driver: { id: "drv", userId: "general", vehicle: "Toyota Corolla", status: "BUSY", rideProduct: "go", currentLat: -30.2, currentLng: 30.77, locationUpdatedAt: new Date(), user: { name: "Sizwe" } },
  orderLines: [{ lineTotalCents: 50000 }],
  vendor: { businessName: "FreshStop", user: { address: { address: "117 Craigieburn Drive, Umkomaas", lat: -30.2, lng: 30.76, profileCompletedAt: "2026-10-01", onboarding: { declarations: { bank: true } } } } },
};
const users: Record<string, Row> = {
  customer: { id: "customer", email: "thandi@example.test", name: "Thandi", phone: "+27821112222", role: "USER", supabaseId: null },
  general: { id: "general", email: "sizwe@example.test", name: "Sizwe", phone: "+27823334444", role: "DRIVER", supabaseId: null },
};
const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null },
  booking: { findUnique: async () => ({ ...booking }) },
};
const harmless = new Proxy({}, { get: () => async () => null });
Object.assign(globalThis, { prisma: new Proxy(specific, { get: (t, k: string) => (k in t ? t[k] : harmless) }) });

const route = await import("../app/api/bookings/[id]/route");
const read = async (user: string) => (await (await route.GET(
  new Request("https://nowww.invalid/api/bookings/b1", { headers: { "x-nowww-user-id": user } }),
  { params: Promise.resolve({ id: "b1" }) },
)).json()).booking;

test("the assigned General gets the handover and the map, not payment or the customer's account", async () => {
  const seen = await read("general");
  assert.equal(seen.dropoff.address, "12 Seaview Road, Umkomaas");
  assert.deepEqual(seen.user, { name: "Thandi Customer", phone: null });
  assert.ok(seen.aiAgentLog.route, "the map lost its route");
  assert.equal(seen.earnCents, 3200);
  const text = JSON.stringify(seen);
  for (const secret of ["+27821112222","cs_secret", "pi_secret", "oz_ref", "908172", "736251", "thandi@example.test", "Milk", "\"customer\""]) {
    assert.equal(text.includes(secret), false, `the General was sent ${secret}`);
  }
});

test("the customer still sees their own order, codes included", async () => {
  const seen = await read("customer");
  assert.equal(seen.otpCode, "908172");
  assert.equal(seen.dropoff.address, "12 Seaview Road, Umkomaas");
});

test("a customer is given the store's address line, never the owner's profile record", async () => {
  const seen = await read("customer");
  assert.equal(seen.storeAddress, "117 Craigieburn Drive, Umkomaas");
  assert.deepEqual(seen.vendor, { businessName: "FreshStop" });
  const text = JSON.stringify(seen);
  for (const secret of ["profileCompletedAt", "declarations"]) assert.equal(text.includes(secret), false, secret);
});

test("customer tracking omits internal checkout metadata and preserves the assigned vehicle snapshot",async()=>{
 const original=booking.aiAgentLog;
 booking.aiAgentLog={...original as Row,stripeCheckoutClaim:{sessionId:"cs_secret",privateClaim:"internal-only"},vehicleIdentity:{vehicle:"Original accepted car",vehicleMake:"Toyota",vehicleModel:"Corolla",vehicleColour:"White",plate:"SYNTHETIC 1"}};
 try{const seen=await read("customer");assert.equal(seen.driver.vehicle,"Original accepted car");assert.equal(seen.driver.plate,"SYNTHETIC 1");assert.equal(JSON.stringify(seen).includes("internal-only"),false);assert.equal(JSON.stringify(seen).includes("cs_secret"),false);}finally{booking.aiAgentLog=original;}
});
