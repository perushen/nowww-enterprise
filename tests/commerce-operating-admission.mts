import { openServiceIntakeFixture } from "./helpers/service-intake-fixture";
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "true", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_controlled_no_provider_calls" });
type Row = Record<string, unknown>;
type Booking = Row & { id: string; userId: string; vendorId: string; status: string; paymentStatus: string };
let merchant: Row;
let bookings: Booking[];
let trace: string[];
let counts: Row[];
let beforeTransaction: (() => void) | undefined;
let afterOwnerLock: (() => void) | undefined;
let capacityAppearsAfterLock = false;
const policy = (maxActiveOrders = 2, maxOrderCents = 50000) => ({ version: 1, timeZone: "Africa/Johannesburg", weekly: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), [{ open: "00:00", close: "24:00" }]])), overrides: { [new Date(Date.now() + 7_200_000).toISOString().slice(0, 10)]: [{ open: "00:00", close: "24:00" }] }, maxActiveOrders, maxOrderCents });
const product = () => ({ id: "sku", vendorId: "merchant", name: "Controlled SKU", price: 100, category: "grocery", available: true, priceConfirmed: true, stockRemaining: null, variantLabel: null, servedHot: false, vendor: { ...merchant } });
const db = {
  serviceIntakeControl: openServiceIntakeFixture,
  vendor: { findUnique: async () => ({ ...merchant }) },
  product: { findMany: async () => [product()] },
  booking: {
    findUnique: async ({ where }: { where: { id: string } }) => { trace.push("read-booking"); return bookings.find(row => row.id === where.id) ?? null; },
    count: async ({ where, ...rest }: { where: Row }) => { counts.push({ where, ...rest }); return bookings.filter(row => row.vendorId === where.vendorId && !["CANCELLED", "COMPLETED"].includes(row.status)).length; },
    upsert: async ({ where, create }: { where: { id: string }; create: Booking }) => { trace.push("write-booking"); const row = bookings.find(row => row.id === where.id); if (row) return row; const created = { ...create, status: "PENDING", paymentStatus: "UNPAID" }; bookings.push(created); return created; },
  },
  orderLine: { createMany: async () => { trace.push("write-lines"); return { count: 1 }; } },
  bookingEvent: { upsert: async () => { trace.push("write-event"); return {}; } },
  $queryRaw: async (sql: TemplateStringsArray, scope?: unknown) => {
    if (sql.join("").includes('"ServiceIntakeControl"')) return [{ scope }];
    if (sql.join("").includes("FOR SHARE OF u")) { trace.push("lock-owner"); afterOwnerLock?.(); return [{ id: "merchant-owner" }]; }
    if (sql.join("").includes('FROM "Vendor"') && sql.join("").includes("FOR UPDATE")) {
      trace.push("lock-merchant");
      if (capacityAppearsAfterLock) bookings.push({ id: "concurrent-other-quote", userId: "someone-else", vendorId: "merchant", status: "PENDING", paymentStatus: "UNPAID" });
      return [{ id: "merchant" }];
    }
    throw new Error("Unexpected SQL in focused admission test");
  },
  $transaction: async <T,>(work: (tx: unknown) => Promise<T>): Promise<T> => { beforeTransaction?.(); return work(db); },
};
Object.assign(globalThis, { prisma: db });
const { prepareQuote, confirmQuote, CommerceError } = await import("../lib/agent-commerce");
beforeEach(() => {
  merchant = { id: "merchant", userId: "merchant-owner", businessName: "Controlled Merchant", approvalStatus: "APPROVED", proposalOnly: false, services: ["GROCERY"], acceptingOrders: true, operatingRevision: 1, operatingPolicy: policy(), user: { address: { address: "Controlled merchant pickup", lat: 1, lng: 1 } } };
  bookings = []; trace = []; counts = []; beforeTransaction = undefined; afterOwnerLock = undefined; capacityAppearsAfterLock = false;
});
const quote = () => prepareQuote("customer", [{ productId: "sku", quantity: 1 }]);

test("collection quote reads current operating policy without reserving a booking", async () => {
  const ready = await quote(); assert.equal(ready.fulfillment, "collection"); assert.equal(ready.totalCents, 10000); assert.equal(bookings.length, 0);
  merchant.acceptingOrders = false;
  await assert.rejects(quote(), error => error instanceof CommerceError && /paused new orders/.test(error.message));
  assert.equal(bookings.length, 0);
});

test("configured maximum total is enforced before a collection quote is returned", async () => {
  merchant.operatingPolicy = policy(2, 9999);
  await assert.rejects(quote(), error => error instanceof CommerceError && /approved total limit/.test(error.message));
  assert.equal(bookings.length, 0);
});

test("delivery quote applies the merchant limit to goods plus the authoritative routing fee", async () => {
  merchant.operatingPolicy = policy(2, 10000);
  assert.equal((await quote()).totalCents, 10000, "The goods alone meet the limit");
  const originalFetch = globalThis.fetch, originalToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  process.env.NEXT_PUBLIC_MAPBOX_TOKEN = "pk.controlled_no_external_io";
  let routeCalls = 0;
  globalThis.fetch = async input => {
    const url = new URL(String(input)); assert.equal(url.hostname, "api.mapbox.com"); assert.match(url.pathname, /directions/); routeCalls++;
    return Response.json({ routes: [{ distance: 10000, duration: 600, geometry: { type: "LineString", coordinates: [[1, 1], [1, 1.01]] } }] });
  };
  try {
    await assert.rejects(prepareQuote("customer", [{ productId: "sku", quantity: 1 }], { address: "Controlled destination", lat: 1.01, lng: 1 }), error => error instanceof CommerceError && /approved total limit/.test(error.message));
    assert.equal(routeCalls, 1); assert.equal(bookings.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN; else process.env.NEXT_PUBLIC_MAPBOX_TOKEN = originalToken;
  }
});

test("new admission locks owner then merchant before booking and atomic snapshot writes", async () => {
  const ready = await quote(); trace = [];
  const booking = await confirmQuote(ready);
  assert.equal(booking.userId, "customer"); assert.equal(bookings.length, 1);
  const owner = trace.indexOf("lock-owner"), vendor = trace.indexOf("lock-merchant"), bookingWrite = trace.indexOf("write-booking");
  assert.ok(owner >= 0 && owner < vendor && vendor < bookingWrite);
  assert.ok(bookingWrite < trace.indexOf("write-lines") && trace.indexOf("write-lines") < trace.indexOf("write-event"));
});

test("pause changed after quote preflight blocks the new commitment inside its transaction", async () => {
  const ready = await quote(); beforeTransaction = () => { merchant.acceptingOrders = false; };
  await assert.rejects(confirmQuote(ready), error => error instanceof CommerceError && /paused new orders/.test(error.message));
  assert.equal(bookings.length, 0); assert.ok(!trace.includes("write-booking"));
});

test("unpaid commitments consume full-cohort capacity and capacity is reread after lock", async () => {
  merchant.operatingPolicy = policy(1); const ready = await quote(); capacityAppearsAfterLock = true;
  await assert.rejects(confirmQuote(ready), error => error instanceof CommerceError && /approved order capacity/.test(error.message));
  assert.equal(bookings.length, 1); assert.equal(bookings[0].id, "concurrent-other-quote");
  assert.ok(counts.length >= 2);
  for (const captured of counts) { const where = captured.where as Row; assert.equal(where.vendorId, "merchant"); assert.ok(!("paymentStatus" in where)); assert.ok(!("take" in captured)); }
});

test("same owned obligation recovers while paused/full without any new admission or writes", async () => {
  const ready = await quote(); const first = await confirmQuote(ready);
  merchant.acceptingOrders = false; merchant.operatingPolicy = policy(1); trace = []; counts = [];
  assert.equal((await confirmQuote(ready)).id, first.id); assert.equal(bookings.length, 1); assert.equal(counts.length, 0); assert.ok(!trace.includes("write-booking"));
});

test("a concurrent duplicate winner is recovered under merchant lock even if policy closes", async () => {
  const ready = await quote();
  beforeTransaction = () => { merchant.acceptingOrders = false; bookings.push({ id: `noah_${ready.id}`, userId: "customer", vendorId: "merchant", status: "PENDING", paymentStatus: "UNPAID" }); };
  const saved = await confirmQuote(ready); assert.equal(saved.id, `noah_${ready.id}`); assert.equal(bookings.length, 1); assert.ok(!trace.includes("write-booking"));
});

test("fresh approval and service permission are checked before stock or booking writes", async () => {
  for (const change of [() => { merchant.approvalStatus = "SUSPENDED"; }, () => { merchant.services = []; }]) {
    merchant.approvalStatus = "APPROVED"; merchant.services = ["GROCERY"]; const ready = await quote(); beforeTransaction = change;
    await assert.rejects(confirmQuote(ready), CommerceError); assert.equal(bookings.length, 0); assert.ok(!trace.includes("write-booking"));
    beforeTransaction = undefined;
  }
});

test("owner moved during merchant lock acquisition fails closed without locking the new owner out of order", async () => {
  const ready = await quote(); afterOwnerLock = () => { merchant.userId = "replacement-owner"; };
  await assert.rejects(confirmQuote(ready), error => error instanceof CommerceError && /Merchant account changed/.test(error.message));
  assert.equal(bookings.length, 0); assert.equal(trace.filter(item => item === "lock-owner").length, 1); assert.ok(!trace.includes("write-booking"));
});
