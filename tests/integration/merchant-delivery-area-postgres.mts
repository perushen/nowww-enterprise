import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOAH_QUOTE_SECRET: "synthetic-delivery-area-no-provider-calls", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_live_synthetic_area_no_provider_calls", NOWWW_LIVE_TRANSPORT: "true", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic-no-provider-calls" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient }, previous = globals.prisma;
const originalFetch = globalThis.fetch;
let routeCalls = 0, afterBookingWrite: (() => void | Promise<void>) | undefined;
let beforeStockRead: (() => Promise<void>) | undefined;
let beforeOwnerLock: (() => Promise<void>) | undefined;
const pickup = { address: "Synthetic area pickup", lat: 1.01, lng: 1.01 }, dropoff = { address: "Synthetic area destination", lat: 1.02, lng: 1.02 }, outside = { address: "Synthetic outside coverage", lat: 1.01, lng: 1.035 };
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  assert.equal(url.hostname, "api.mapbox.com", "Only the intercepted routing boundary may be requested");
  routeCalls++;
  return Response.json({ routes: [{ distance: 2000, duration: 300, geometry: { type: "LineString", coordinates: [[pickup.lng, pickup.lat], [dropoff.lng, dropoff.lat]] } }] });
};
function wrap(client: PrismaClient | Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(client, { get(target, key) {
    const value = Reflect.get(target, key);
    if (key === "$queryRaw") return async (...args: unknown[]) => {
      if (Array.isArray(args[0]) && args[0].join("").includes("FOR SHARE OF u") && beforeOwnerLock) {
        const action = beforeOwnerLock; beforeOwnerLock = undefined; await action();
      }
      return value.apply(target, args);
    };
    if (key === "product") return new Proxy(value, { get(model, operation) {
      const method = Reflect.get(model, operation);
      if (typeof method !== "function") return method;
      return async (...args: unknown[]) => {
        if (operation === "findMany" && beforeStockRead) { const action = beforeStockRead; beforeStockRead = undefined; await action(); }
        return method.apply(model, args);
      };
    } });
    if (key === "booking") return new Proxy(value, { get(model, operation) {
      const method = Reflect.get(model, operation);
      if (typeof method !== "function") return method;
      return async (...args: unknown[]) => {
        const result = await method.apply(model, args);
        if ((operation === "upsert" || operation === "updateMany") && afterBookingWrite) { const action = afterBookingWrite; afterBookingWrite = undefined; await action(); }
        return result;
      };
    } });
    return typeof value === "function" ? value.bind(target) : value;
  } }) as Prisma.TransactionClient;
}
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number }) => target.$transaction(tx => work(wrap(tx)), options);
  return Reflect.get(wrap(target), key);
} });
const commerce = await import("../../lib/agent-commerce");
const dispatch = await import("../../lib/dispatch-offers");
const jobs = await import("../../app/api/drivers/jobs/route");
const { resetRateLimits } = await import("../../lib/rate-limit");
const tag = randomUUID(), ids = ["customer", "merchant", "driver"].map(label => `area-${tag}-${label}`);
let vendorId: string, productId: string, driverId: string;
const bookingIds: string[] = [];
function configure() {
  // Mathematical fixture only; never an operating-zone recommendation.
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates: [[[1, 1], [1.03, 1], [1.03, 1.03], [1, 1.03], [1, 1]]] });
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "true";
}
const request = (body?: unknown) => new Request("http://127.0.0.1/api/drivers/jobs", { method: body ? "POST" : "GET", headers: { "x-nowww-user-id": ids[2], "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const accept = (id: string) => jobs.POST(request({ bookingId: id, action: "accept" }));
before(async () => {
  await db.user.createMany({ data: ids.map((id, i) => ({ id, email: `${id}@example.invalid`, phone: id, name: "Synthetic area actor", role: i === 1 ? "VENDOR" : i === 2 ? "DRIVER" : "USER", ...(i === 1 ? { address: pickup } : {}) })) });
  vendorId = (await db.vendor.create({ data: { userId: ids[1], businessName: "Synthetic Area Store", services: ["GROCERY", "BEAUTY", "FASHION"], approvalStatus: "APPROVED" } })).id;
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic area item", price: 20, category: "grocery", priceConfirmed: true, stockRemaining: 10 } })).id;
  driverId = (await db.driver.create({ data: { userId: ids[2], approvalStatus: "APPROVED", status: "ONLINE", vehicle: "Synthetic vehicle", rideProduct: "go", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } })).id;
});
beforeEach(async () => {
  afterBookingWrite = undefined; beforeStockRead = undefined; beforeOwnerLock = undefined; resetRateLimits(); configure(); routeCalls = 0;
  process.env.STRIPE_SECRET_KEY = "sk_live_synthetic_area_no_provider_calls";
  await db.user.update({ where: { id: ids[1] }, data: { address: pickup } });
  await db.booking.updateMany({ where: { id: { in: bookingIds } }, data: { status: "CANCELLED", driverId: null } });
  await db.driver.update({ where: { id: driverId }, data: { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date() } });
});
after(async () => {
  afterBookingWrite = undefined; beforeStockRead = undefined; beforeOwnerLock = undefined; globalThis.fetch = originalFetch;
  try {
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.product.deleteMany({ where: { vendorId } }); await db.vendor.deleteMany({ where: { id: vendorId } });
    await db.driver.deleteMany({ where: { id: driverId } }); await db.user.deleteMany({ where: { id: { in: ids } } });
  } finally { globals.prisma = previous; await db.$disconnect(); }
});
const quote = (destination = dropoff) => commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }], destination);
async function paid(type: "GROCERY" | "BEAUTY" | "FASHION" = "GROCERY", destination = dropoff, testMode = false) {
  const id = `area-job-${randomUUID()}`; bookingIds.push(id);
  return db.booking.create({ data: { id, userId: ids[0], vendorId, type, fulfillment: "delivery", paymentStatus: "PAID", paidAt: new Date(), paymentProvider: "synthetic-ci-only", status: "PENDING", merchantStatus: "READY", dispatchReady: true, pickup, dropoff: destination, total: 40, totalCents: 4000, aiAgentLog: { testMode }, otpCode: "123456", pickupCode: "654321" } });
}
test("live merchant quotes reject missing, unapproved and outside coverage before routing or persistence", async () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON;
  await assert.rejects(quote(), /approves the service area/);
  configure(); process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false";
  await assert.rejects(quote(), /approves the service area/);
  configure(); await assert.rejects(quote(outside), /Pickup and destination/);
  assert.equal(routeCalls, 0); assert.equal(await db.booking.count({ where: { userId: ids[0] } }), 0);
});
test("collection quote and confirmation remain available without transport coverage", async () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON;
  const q = await commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }]); bookingIds.push(`noah_${q.id}`);
  const row = await commerce.confirmQuote(q);
  assert.equal(row.fulfillment, "collection"); assert.equal(row.driverId, null); assert.equal(row.dispatchReady, false); assert.equal(routeCalls, 0);
});
test("food collection quotes and legacy DELIVERY collections never require GPS, coverage or General dispatch", async () => {
  delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  await db.driver.update({ where: { id: driverId }, data: { status: "OFFLINE", currentLat: null, currentLng: null, locationUpdatedAt: null } });
  await db.product.update({ where: { id: productId }, data: { category: "food" } });
  try {
    const q = await commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }]), id = `noah_${q.id}`; bookingIds.push(id);
    assert.equal(q.type, "GROCERY", "Current catalogue food maps to the canonical commerce type");
    const confirmed = await commerce.confirmQuote(q);
    assert.equal(confirmed.fulfillment, "collection"); assert.equal(confirmed.dispatchReady, false); assert.equal(confirmed.driverId, null);
    assert.equal(routeCalls, 0); assert.equal(await db.orderLine.count({ where: { bookingId: id } }), 1);
    // Historical food records may use DELIVERY. This explicitly synthetic paid
    // fixture checks their existing fulfilment boundary, not payment evidence.
    await db.booking.update({ where: { id }, data: { type: "DELIVERY", paymentStatus: "PAID", paymentProvider: "synthetic-ci-only", paidAt: new Date(), merchantStatus: "READY" } });
    assert.equal((await dispatch.openWave(id)).offered, 0);
    assert.equal(await db.dispatchOffer.count({ where: { bookingId: id } }), 0);
    assert.equal((await accept(id)).status, 404);
    const held = await db.booking.findUniqueOrThrow({ where: { id } });
    assert.equal(held.fulfillment, "collection"); assert.equal(held.driverId, null); assert.equal(held.dispatchReady, false);
  } finally { await db.product.update({ where: { id: productId }, data: { category: "grocery" } }); }
});
test("signed live delivery is rechecked when coverage changes before confirmation", async () => {
  const q = await quote(); bookingIds.push(`noah_${q.id}`);
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false";
  await assert.rejects(commerce.confirmQuote(q), /approves the service area/);
  assert.equal(await db.booking.findUnique({ where: { id: `noah_${q.id}` } }), null);
});
test("locked confirmation rolls back booking, stock and lines if coverage changes during persistence", async () => {
  const q = await quote(), id = `noah_${q.id}`; bookingIds.push(id);
  const stock = (await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining;
  afterBookingWrite = () => { process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false"; };
  await assert.rejects(commerce.confirmQuote(q), /approves the service area/);
  assert.equal(await db.booking.findUnique({ where: { id } }), null);
  assert.equal(await db.orderLine.count({ where: { bookingId: id } }), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, stock);
});
test("merchant confirmation requires an eligible General inside the approved zone", async () => {
  const q = await quote(); bookingIds.push(`noah_${q.id}`);
  await db.driver.update({ where: { id: driverId }, data: { currentLat: outside.lat, currentLng: outside.lng } });
  await assert.rejects(commerce.confirmQuote(q), /No nearby General/);
  assert.equal(await db.booking.findUnique({ where: { id: `noah_${q.id}` } }), null);
});
test("locked confirmation rereads a merchant pickup moved after the initial lookup", async () => {
  const q = await quote(), id = `noah_${q.id}`; bookingIds.push(id);
  // The profile edit commits after quote preflight and before admission takes
  // its User SHARE lock. The separate test below proves edits after that lock
  // wait for commit, rather than making this hook deliberately deadlock.
  beforeOwnerLock = async () => { await db.user.update({ where: { id: ids[1] }, data: { address: outside } }); };
  await assert.rejects(commerce.confirmQuote(q), /Merchant pickup address changed/);
  assert.equal(await db.booking.findUnique({ where: { id } }), null);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId: id } }), 0);
});
test("a merchant pin edit waits for the validated delivery confirmation to commit", async () => {
  const q = await quote(), id = `noah_${q.id}`; bookingIds.push(id);
  let entered!: () => void, resume!: () => void;
  const held = new Promise<void>(resolve => { entered = resolve; }), release = new Promise<void>(resolve => { resume = resolve; });
  // Run only inside the actual business transaction, after pin locks and area
  // checks and before stock writes. The catalogue preflight is not paused.
  const originalTransaction = globals.prisma!.$transaction;
  beforeStockRead = undefined;
  globals.prisma = new Proxy(globals.prisma!, { get(target, key) {
    if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>) => originalTransaction(async tx => {
      beforeStockRead = async () => { entered(); await release; };
      return work(tx);
    });
    return Reflect.get(target, key);
  } });
  let moving: Promise<unknown> | undefined;
  const confirming = commerce.confirmQuote(q);
  try {
    await Promise.race([held, confirming.then(() => { throw new Error("Confirmation did not pause at the stock boundary"); })]);
    moving = db.user.update({ where: { id: ids[1] }, data: { address: outside } });
    // Force the lazy Prisma operation to execute before observing its lock.
    const moveFinished = moving.then(() => true);
    const deadline = Date.now() + 3000;
    let waiting = false;
    while (Date.now() < deadline) {
      const rows = await db.$queryRaw<Array<{ waiting: bigint }>>`SELECT count(*) AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (Number(rows[0].waiting) > 0) { waiting = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(waiting, true, "The concurrent merchant pin write must wait on PostgreSQL, rather than racing the validated order");
    resume(); await confirming; await moveFinished;
    assert.deepEqual((await db.booking.findUniqueOrThrow({ where: { id } })).pickup, pickup);
  } finally {
    resume(); await confirming.catch(() => undefined); await moving?.catch(() => undefined);
    globals.prisma = new Proxy(db, { get(target, key) {
      if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number }) => target.$transaction(tx => work(wrap(tx)), options);
      return Reflect.get(wrap(target), key);
    } });
  }
});
for (const type of ["GROCERY", "BEAUTY", "FASHION"] as const) test(`${type} delivery outside coverage cannot be offered, listed or accepted; paid obligation remains visible`, async () => {
  const row = await paid(type, outside);
  assert.equal((await dispatch.openWave(row.id)).offered, 0);
  const feed = await (await jobs.GET(request())).json(); assert.ok(!feed.jobs.some((j: { id: string }) => j.id === row.id));
  assert.equal((await accept(row.id)).status, 409);
  const held = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(held.paymentStatus, "PAID"); assert.equal(held.status, "PENDING"); assert.equal(held.driverId, null);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: row.id } }), 0);
});
test("out-of-area General cannot receive or claim an otherwise covered merchant delivery", async () => {
  const row = await paid(); await db.driver.update({ where: { id: driverId }, data: { currentLat: outside.lat, currentLng: outside.lng } });
  assert.equal((await dispatch.openWave(row.id)).offered, 0); assert.equal((await accept(row.id)).status, 409);
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driverId } })).status, "ONLINE");
});
test("locked merchant delivery claim rechecks coverage and rolls back assignment and General BUSY state", async () => {
  const row = await paid(); assert.equal((await dispatch.openWave(row.id)).offered, 1);
  afterBookingWrite = () => { process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false"; };
  assert.equal((await accept(row.id)).status, 409);
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driverId } })).status, "ONLINE");
  const held = await db.booking.findUniqueOrThrow({ where: { id: row.id } }); assert.equal(held.status, "PENDING"); assert.equal(held.driverId, null);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: row.id, event: "DRIVER_ASSIGNED" } }), 0);
});
test("covered live merchant delivery succeeds and a subsequent zone closure preserves the assigned journey", async () => {
  const q = await quote(), id = `noah_${q.id}`; bookingIds.push(id);
  const confirmed = await commerce.confirmQuote(q);
  assert.equal(confirmed.fulfillment, "delivery");
  assert.equal(await db.orderLine.count({ where: { bookingId: id } }), 1);
  const row = await paid();
  assert.equal((await dispatch.openWave(row.id)).offered, 1);
  assert.equal((await accept(row.id)).status, 200);
  process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "false";
  const started = await jobs.POST(request({ bookingId: row.id, action: "start", otp: "654321" }));
  assert.equal(started.status, 200);
  const held = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(held.status, "IN_PROGRESS"); assert.equal(held.driverId, driverId); assert.equal(held.paymentStatus, "PAID");
});
test("explicit test-mode merchant delivery retains its declared rehearsal boundary", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_synthetic_area_no_provider_calls"; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON;
  const q = await quote(outside); assert.equal(q.testMode, true); bookingIds.push(`noah_${q.id}`);
  const booking = await commerce.confirmQuote(q); assert.equal(booking.fulfillment, "delivery");
  const row = await paid("GROCERY", outside, true); assert.equal((await dispatch.openWave(row.id)).offered, 1);
  assert.equal((await accept(row.id)).status, 200);
});
