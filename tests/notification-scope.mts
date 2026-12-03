import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no provider. Proves fan-out cannot leak one actor's
// order to unrelated merchants or to drivers who are not eligible to serve it.
type Row = Record<string, unknown>;
const pickup = { address: "Store", lat: -29.85, lng: 31.02 };
const vendors: Row[] = [
  { id: "storeA", userId: "merchantA" },
  { id: "storeB", userId: "merchantB" },
];
const drivers: Row[] = [
  { userId: "near", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(), locationAccuracy: 10 },
  { userId: "far", currentLat: -26.2, currentLng: 28.05, locationUpdatedAt: new Date(), locationAccuracy: 10 },
  { userId: "stale", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(Date.now() - 100000), locationAccuracy: 10 },
  { userId: "inaccurate", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(), locationAccuracy: 900 },
].map(driver => ({ ...driver, user: { documents: [] } }));
let booking: Row;
function reset(overrides: Row = {}) {
  booking = {
    id: "order", userId: "customer", type: "GROCERY", status: "PENDING",
    paymentStatus: "PAID", dispatchReady: true, driverId: null,
    fulfillment: "delivery", vendorId: "storeA", pickup, aiAgentLog: { testMode: true },
    ...overrides,
  };
}
reset();
const sent: Array<{ userId: string; type: string }> = [];
let driverQueries = 0;
Object.assign(globalThis, {
  prisma: {
    booking: { findUnique: async () => booking },
    vendor: {
      findUnique: async ({ where }: { where: Row }) => vendors.find(v => v.id === where.id) ?? null,
      // A vertical-wide merchant lookup is the leak this suite exists to prevent.
      findMany: async () => { throw new Error("merchant fan-out must be scoped to the booking owner"); },
    },
    driver: {
      findMany: async ({ where }: { where: Row }) => {
        driverQueries++;
        assert.equal(where.status, "ONLINE", "dispatch fan-out must not include BUSY drivers");
        return drivers;
      },
    },
    notification: {
      create: async ({ data }: { data: Row }) => { sent.push(data as never); return data; },
      upsert: async ({ create }: { create: Row }) => { const existing = sent.find(n => (n as unknown as Row).id === create.id); if (existing) return existing; sent.push(create as never); return create; },
      createMany: async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => { const rows = skipDuplicates ? data.filter(row => !sent.some(existing => (existing as unknown as Row).id === row.id)) : data; sent.push(...(rows as never[])); return { count: rows.length }; },
    },
  },
});
const { notifyMerchantsForOrder, notifyPaymentReceived } = await import("../lib/notifications");
const recipients = (type?: string) => sent.filter(n => !type || n.type === type).map(n => n.userId).sort();

test("merchant alerts reach only the merchant that owns the order", async () => {
  reset();
  sent.length = 0;
  await notifyMerchantsForOrder({ bookingId: "order", type: "GROCERY", total: 120 });
  assert.deepEqual(recipients(), ["merchantA"]);
});

test("an order with no authoritative merchant notifies no merchant", async () => {
  reset({ vendorId: null });
  sent.length = 0;
  assert.deepEqual(await notifyMerchantsForOrder({ bookingId: "order", type: "GROCERY", total: 120 }), []);
  assert.deepEqual(recipients(), []);
});

test("settlement notifies the customer, the owning merchant and only eligible drivers", async () => {
  reset();
  sent.length = 0;
  driverQueries = 0;
  await notifyPaymentReceived({ bookingId: "order", userId: "customer", type: "GROCERY", total: 120, provider: "stripe" });
  assert.deepEqual(recipients("PAYMENT_RECEIVED"), ["customer"]);
  assert.deepEqual(recipients("ORDER_PLACED"), ["merchantA"]);
  assert.deepEqual(recipients("JOB_REQUEST"), ["near"]);
  assert.equal(driverQueries, 1);
  assert.equal(sent.some(n => n.userId === "merchantB"), false);
});

test("settlement on an unready order reaches no driver", async () => {
  reset({ dispatchReady: false });
  sent.length = 0;
  await notifyPaymentReceived({ bookingId: "order", userId: "customer", type: "GROCERY", total: 120, provider: "stripe" });
  assert.deepEqual(recipients("JOB_REQUEST"), []);
});


test("payment retry keeps one receipt and cannot redirect merchant notice using commerce JSON", async () => {
  reset();
  sent.length = 0;
  const payment = { bookingId: "order", userId: "customer", type: "GROCERY", total: 120, provider: "stripe", commerce: { source: "noah-commerce", vendorId: "storeB" } };
  await notifyPaymentReceived(payment);
  await notifyPaymentReceived(payment);
  assert.deepEqual(recipients("PAYMENT_RECEIVED"), ["customer"]);
  assert.deepEqual(recipients("ORDER_PAID"), ["merchantA"]);
  assert.equal(sent.some(notice => notice.userId === "merchantB"), false);
});

test("live merchant job fan-out refuses unapproved coverage and a General outside the current polygon", async () => {
  const original = { area: process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON, approved: process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED, lng: drivers[0].currentLng };
  const { notifyOnlineDrivers } = await import("../lib/notifications");
  try {
    reset({ dropoff: pickup, aiAgentLog: { testMode: false } }); sent.length = 0; driverQueries = 0;
    delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
    await notifyOnlineDrivers({ bookingId: "order", type: "GROCERY", total: 120 });
    assert.deepEqual(recipients("JOB_REQUEST"), []); assert.equal(driverQueries, 0);
    // Mathematical fixture, not proposed merchant operating geography.
    process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates: [[[31.01, -29.86], [31.03, -29.86], [31.03, -29.84], [31.01, -29.84], [31.01, -29.86]]] });
    process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "true";
    drivers[0].currentLng = 31.035;
    await notifyOnlineDrivers({ bookingId: "order", type: "GROCERY", total: 120 });
    assert.deepEqual(recipients("JOB_REQUEST"), []);
    drivers[0].currentLng = pickup.lng;
    await notifyOnlineDrivers({ bookingId: "order", type: "GROCERY", total: 120 });
    assert.deepEqual(recipients("JOB_REQUEST"), ["near"]);
  } finally {
    drivers[0].currentLng = original.lng;
    for (const [key, value] of Object.entries({ NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON: original.area, NOWWW_TRANSPORT_SERVICE_AREA_APPROVED: original.approved })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
