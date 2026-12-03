import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. Proves that the audit trail is written on real
// lifecycle moves, that required history commits with the move, and that
// secrets never reach the trail.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const pickup = { address: "Store", lat: -29.85, lng: 31.02 };
let booking: Row;
let vendor: Row;
let events: Row[];
let failEventWrites: boolean;

function reset() {
  booking = {
    id: "order", userId: "customer", type: "GROCERY", status: "PENDING",
    paymentStatus: "PAID", merchantStatus: "PENDING", fulfillment: "delivery",
    dispatchReady: false, driverId: null, vendorId: "store", pickup,
    total: 120, totalCents: 12000, currency: "zar",
    otpCode: "123456", pickupCode: "654321", aiAgentLog: null,
  };
  vendor = { id: "store", userId: "merchant", businessName: "Store", approvalStatus: "APPROVED" };
  events = [];
  failEventWrites = false;
}
reset();

const users: Record<string, Row> = {
  customer: { id: "customer", email: "customer@test.invalid", name: "Customer", phone: "+27821111111", role: "USER" },
  merchant: { id: "merchant", email: "merchant@test.invalid", name: "Merchant", phone: "+27821111112", role: "VENDOR" },
};

Object.assign(globalThis, {
  prisma: {
    user: { findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null },
    vendor: { findUnique: async () => structuredClone(vendor) },
    booking: {
      findUnique: async () => structuredClone(booking),
      updateMany: async ({ data }: { data: Row }) => { Object.assign(booking, data); return { count: 1 }; },
    },
    inventoryReservation: { findMany: async () => [], updateMany: async () => ({count:0}) },
    substitutionOffer: { findMany: async () => [] },
    partialAdjustment: { findMany: async () => [] },
    bookingEvent: {
      create: async ({ data }: { data: Row }) => {
        if (failEventWrites) throw new Error("Audit table unavailable");
        events.push(data);
        return data;
      },
    },
    driver: { findMany: async () => [] },
    notification: {
      create: async ({ data }: { data: Row }) => data,
      upsert: async ({ create }: { create: Row }) => create,
      createMany: async ({ data }: { data: Row[] }) => ({ count: data.length }),
    },
  },
});

const auditDb = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
auditDb.$queryRaw = async () => [];
auditDb.$transaction = async (work: (tx: unknown) => Promise<unknown>) => {
  const snapshot = structuredClone({ booking, events });
  try { return await work(auditDb); }
  catch (error) { booking = snapshot.booking; events = snapshot.events; throw error; }
};

const ack = await import("../app/api/vendors/orders/ack/route");

const req = (actor: string, body: Row) =>
  new Request("https://nowww.invalid/api/vendors/orders/ack", {
    method: "POST",
    headers: { "content-type": "application/json", "x-nowww-user-id": actor },
    body: JSON.stringify(body),
  });

const names = () => events.map((e) => e.event);

test("merchant preparation and readiness are both recorded with who did it", async () => {
  reset();
  assert.equal((await ack.POST(req("merchant", { bookingId: "order" }))).status, 200);
  assert.deepEqual(names(), ["MERCHANT_PREPARING"]);
  assert.equal(events[0].actorType, "MERCHANT");
  assert.equal(events[0].actorId, "store");
  assert.equal(events[0].previousState, "PENDING");
  assert.equal(events[0].nextState, "PREPARING");

  assert.equal((await ack.POST(req("merchant", { bookingId: "order", action: "ready" }))).status, 200);
  // Readiness is what opens dispatch, so both facts are recorded.
  assert.deepEqual(names(), ["MERCHANT_PREPARING", "MERCHANT_READY", "DISPATCH_OPENED"]);
  assert.equal(booking.dispatchReady, true);
});

test("a collection order becomes ready without opening dispatch", async () => {
  reset();
  booking.fulfillment = "collection";
  await ack.POST(req("merchant", { bookingId: "order" }));
  await ack.POST(req("merchant", { bookingId: "order", action: "ready" }));
  assert.equal(names().includes("DISPATCH_OPENED"), false);
  assert.equal(booking.dispatchReady, false);
});

test("readiness cannot skip preparation", async () => {
  reset();
  const skipped = await ack.POST(req("merchant", { bookingId: "order", action: "ready" }));
  assert.equal(skipped.status, 409);
  assert.deepEqual(names(), [], "a refused move writes no history");
  assert.equal(booking.merchantStatus, "PENDING");
});

test("preparation cannot be rewound once ready", async () => {
  reset();
  await ack.POST(req("merchant", { bookingId: "order" }));
  await ack.POST(req("merchant", { bookingId: "order", action: "ready" }));
  const rewind = await ack.POST(req("merchant", { bookingId: "order" }));
  assert.equal(rewind.status, 409);
  assert.equal(booking.merchantStatus, "READY");
});

test("a required audit failure rolls back merchant preparation", async () => {
  reset();
  failEventWrites = true;
  const res = await ack.POST(req("merchant", { bookingId: "order" }));
  assert.equal(res.status, 409, "the merchant action can be safely retried");
  assert.equal(booking.merchantStatus, "PENDING");
  assert.deepEqual(events, [], "neither the move nor partial history survives");
  failEventWrites = false;
  assert.equal((await ack.POST(req("merchant", { bookingId: "order" }))).status, 200);
  assert.deepEqual(names(), ["MERCHANT_PREPARING"], "retry commits exactly one preparation event");
});

test("a required readiness audit failure keeps dispatch closed and preserves prior history", async () => {
  reset();
  assert.equal((await ack.POST(req("merchant", { bookingId: "order" }))).status, 200);
  failEventWrites = true;
  assert.equal((await ack.POST(req("merchant", { bookingId: "order", action: "ready" }))).status, 409);
  assert.equal(booking.merchantStatus, "PREPARING");
  assert.equal(booking.dispatchReady, false);
  assert.deepEqual(names(), ["MERCHANT_PREPARING"]);
  failEventWrites = false;
  assert.equal((await ack.POST(req("merchant", { bookingId: "order", action: "ready" }))).status, 200);
  assert.deepEqual(names(), ["MERCHANT_PREPARING", "MERCHANT_READY", "DISPATCH_OPENED"]);
});

test("the trail carries no handover codes or payment secrets", async () => {
  reset();
  await ack.POST(req("merchant", { bookingId: "order" }));
  await ack.POST(req("merchant", { bookingId: "order", action: "ready" }));
  const serialised = JSON.stringify(events);
  for (const secret of ["123456", "654321"]) {
    assert.equal(serialised.includes(secret), false, `handover code ${secret} must never be recorded`);
  }
});
