import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic-customer-location-no-network",
  NOWWW_LOCATION_FRESHNESS_SECONDS: "5", NOWWW_LOCATION_ACCURACY_METRES: "25",
});
for (const name of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[name];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previousClient = globals.prisma;
globals.prisma = db;
const originalFetch = globalThis.fetch;
let geocoderCalls = 0;
let roadCalls = 0;
let providerMode: "ok" | "failure" | "malformed" | "invalid-candidates" = "ok";
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.hostname, "api.mapbox.com", "No other provider or outbound call is allowed");
  assert.ok(options?.signal, "Provider I/O must have a bounded abort signal");
  if (url.pathname.startsWith("/geocoding/")) {
    geocoderCalls++;
    assert.equal(url.searchParams.get("country"), "za");
    assert.equal(url.searchParams.get("limit"), "5");
    if (providerMode === "failure") return Response.json({}, { status: 503 });
    if (providerMode === "malformed") return Response.json({ features: "not-an-array" });
    if (providerMode === "invalid-candidates") return Response.json({ features: [null, { id: "bad", place_name: "Invalid latitude", center: [31, 91] }, { id: "bad", place_name: "Invalid longitude", center: [181, -29] }, { id: "bad", place_name: "String coordinate", center: ["31", -29] }] });
    return Response.json({ features: Array.from({ length: 9 }, (_, i) => ({ id: `synthetic-${i}-` + "x".repeat(220), place_name: `Synthetic bounded place ${i}: ` + "x".repeat(320), center: [31 + i / 1000, -29], secret: "Synthetic provider-private field" })) });
  }
  assert.match(url.pathname, /^\/directions\/v5\/mapbox\/driving\//);
  roadCalls++;
  if (providerMode === "failure") return Response.json({}, { status: 503 });
  return Response.json({ routes: [{ distance: 6000, duration: 660, geometry: { type: "LineString", coordinates: [[31, -29], [31.02, -29.02]] } }] });
};
const places = await import("../../app/api/ride/places/route");
const tracking = await import("../../app/api/drivers/live/route");
const cancellation = await import("../../app/api/bookings/[id]/cancel/route");
const { resetEtaCache } = await import("../../lib/route-cache");
const tag = randomUUID();
const users = ["owner", "stranger", "general", "operator", "merchant"].map(kind => `qa-location-${kind}-${tag}`);
const [owner, stranger, general, operator, merchant] = users;
const bookingId = `qa-location-booking-${tag}`;
let driverId: string;
let vendorId: string;
function request(path: string, actor?: string) {
  return new Request(`http://127.0.0.1${path}`, { headers: actor ? { "x-nowww-user-id": actor } : {} });
}
const context = { params: Promise.resolve({ id: bookingId }) };
const track = (actor = owner) => tracking.GET(request(`/api/drivers/live?bookingId=${bookingId}`, actor));
const search = (query: string, actor?: string) => places.GET(request(`/api/ride/places?query=${encodeURIComponent(query)}`, actor));

before(async () => {
  await db.user.createMany({ data: users.map((id, i) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic customer location actor", role: i === 2 ? "DRIVER" as const : i === 3 ? "ADMIN" as const : i === 4 ? "VENDOR" as const : "USER" as const })) });
  const driver = await db.driver.create({ data: { userId: general, vehicle: "Synthetic QA vehicle", status: "BUSY", approvalStatus: "APPROVED", currentLat: -29, currentLng: 31, locationUpdatedAt: new Date(), locationAccuracy: 5 } });
  driverId = driver.id;
  const vendor = await db.vendor.create({ data: { userId: merchant, businessName: "Synthetic QA merchant", services: ["GROCERY"] } });
  vendorId = vendor.id;
  await db.booking.create({ data: { id: bookingId, userId: owner, driverId, type: "RIDE", status: "ASSIGNED", paymentStatus: "PAID", total: 100, totalCents: 10000, creditAppliedCents: 1500, pickup: { address: "Synthetic pickup", lat: -29.02, lng: 31.02 }, dropoff: { address: "Synthetic destination", lat: -29.04, lng: 31.04 } } });
});
after(async () => {
  globalThis.fetch = originalFetch;
  globals.prisma = db;
  try {
    await db.booking.deleteMany({ where: { id: bookingId, userId: owner } });
    await db.driver.deleteMany({ where: { id: driverId, userId: general } });
    await db.vendor.deleteMany({ where: { id: vendorId, userId: merchant } });
    await db.rateLimitCounter.deleteMany({ where: { key: { in: users.map(id => `routing:user:${id}`) } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    assert.equal(await db.booking.count({ where: { id: bookingId } }), 0);
    assert.equal(await db.user.count({ where: { id: { in: users } } }), 0);
  } finally { globals.prisma = previousClient; resetEtaCache(); await db.$disconnect(); }
});

test("actual address-search handler needs auth, validates before I/O, bounds provider data and uses shared PostgreSQL rate limiting", async () => {
  assert.equal((await search("Synthetic landmark")).status, 401);
  for (const query of ["", "ab", "x".repeat(201), "Synthetic\u0000landmark"]) assert.equal((await search(query, owner)).status, 400);
  assert.equal(geocoderCalls, 0);
  for (const mode of ["failure", "malformed"] as const) {
    providerMode = mode;
    const result = await search("Synthetic landmark", owner);
    assert.equal(result.status, 503);
    assert.equal((await result.text()).includes("pk.synthetic"), false);
  }
  providerMode = "invalid-candidates";
  const invalid = await search("Synthetic landmark", owner);
  assert.equal(invalid.status, 200);
  assert.deepEqual((await invalid.json()).places, []);
  providerMode = "ok";
  const found = await search("Synthetic landmark", owner);
  assert.equal(found.status, 200);
  const projected = (await found.json()).places;
  assert.equal(projected.length, 5);
  for (const place of projected) {
    assert.deepEqual(Object.keys(place).sort(), ["address", "id", "lat", "lng"]);
    assert.ok(place.id.length <= 200 && place.address.length <= 300);
    assert.ok(Number.isFinite(place.lat) && Number.isFinite(place.lng));
  }
  const beforeLimit = geocoderCalls;
  await db.rateLimitCounter.upsert({ where: { key: `routing:user:${owner}` }, create: { key: `routing:user:${owner}`, count: 20, windowEnd: new Date(Date.now() + 60000) }, update: { count: 20, windowEnd: new Date(Date.now() + 60000) } });
  const limited = await search("Synthetic landmark", owner);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal(geocoderCalls, beforeLimit, "The denied request cannot spend provider budget");
  assert.equal(await db.booking.count({ where: { userId: owner } }), 1, "Searching places cannot create another booking or fare");
});

test("actual tracking handler suppresses future, poor-accuracy and configured-stale ETA, retains honest last-known coordinates and degrades on provider failure", async () => {
  resetEtaCache();
  assert.equal((await track(stranger)).status, 404);
  assert.equal((await tracking.GET(request(`/api/drivers/live?bookingId=${bookingId}`))).status, 401);
  assert.equal(roadCalls, 0);
  for (const sample of [
    { at: new Date(Date.now() + 60000), accuracy: 5, freshness: "unknown", future: true },
    { at: new Date(), accuracy: 26, freshness: "stale", future: false },
    { at: new Date(Date.now() - 6000), accuracy: 5, freshness: "stale", future: false },
  ]) {
    await db.driver.update({ where: { id: driverId }, data: { locationUpdatedAt: sample.at, locationAccuracy: sample.accuracy } });
    const result = await track();
    assert.equal(result.status, 200);
    const body = await result.json();
    assert.equal(body.freshness, sample.freshness);
    assert.equal(body.etaMin, null);
    assert.equal(body.etaFresh, null);
    assert.equal(body.drivers.length, 1, "Last known pin is retained without inventing movement");
    assert.equal(body.simulated, false);
    if (sample.future) assert.equal(body.ageSeconds, null);
    assert.equal(roadCalls, 0, "Unusable GPS cannot spend ETA routing");
  }
  await db.driver.update({ where: { id: driverId }, data: { locationUpdatedAt: new Date(), locationAccuracy: 5 } });
  providerMode = "ok";
  const fresh = await (await track()).json();
  assert.equal(fresh.freshness, "fresh");
  assert.equal(fresh.etaMin, 11);
  assert.equal(fresh.etaFresh, true);
  assert.equal(roadCalls, 1);
  resetEtaCache();
  providerMode = "failure";
  const failed = await track();
  assert.equal(failed.status, 200);
  const failedBody = await failed.json();
  assert.equal(failedBody.etaMin, null);
  assert.equal(failedBody.drivers.length, 1);
  assert.equal(failedBody.freshness, "fresh", "GPS freshness is independent of route availability");
  await db.booking.update({ where: { id: bookingId }, data: { status: "COMPLETED" } });
  const stopped = await (await track()).json();
  assert.equal(stopped.freshness, "inactive");
  assert.deepEqual(stopped.drivers, []);
  assert.equal(stopped.etaMin, null);
});

test("actual cancellation preview is private, fee-zero, state-aware and read-only without refund/provider actions", async () => {
  const path = `/api/bookings/${bookingId}/cancel`;
  assert.equal((await cancellation.GET(request(path), context)).status, 401);
  for (const actor of [stranger, general, merchant]) assert.equal((await cancellation.GET(request(path, actor), context)).status, 404);
  const beforeRoad = roadCalls;
  const beforeGeocoder = geocoderCalls;
  for (const status of ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"] as const) {
    await db.booking.update({ where: { id: bookingId }, data: { status, vendorId: null, merchantStatus: "NOT_REQUIRED" } });
    const response = await cancellation.GET(request(path, owner), context);
    assert.equal(response.status, 200);
    const { policy } = await response.json();
    assert.equal(policy.eligible, ["PENDING", "ASSIGNED"].includes(status));
    assert.equal(policy.feeCents, 0);
    assert.equal(policy.refundCents, 8500, "Preview refunds the collected payment, excluding reward credit");
    assert.match(policy.confirmation, /request.*refund/i);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).status, status);
  }
  for (const merchantStatus of ["PREPARING", "READY"]) {
    await db.booking.update({ where: { id: bookingId }, data: { status: "PENDING", vendorId, merchantStatus } });
    const policy = (await (await cancellation.GET(request(path, owner), context)).json()).policy;
    assert.equal(policy.eligible, false);
    assert.match(policy.reason, /store has already started/i);
  }
  await db.booking.update({ where: { id: bookingId }, data: { status: "PENDING", vendorId: null, paymentStatus: "UNPAID" } });
  assert.equal((await (await cancellation.GET(request(path, owner), context)).json()).policy.refundCents, null);
  assert.equal((await cancellation.GET(request(path, operator), context)).status, 200);
  assert.equal(roadCalls, beforeRoad);
  assert.equal(geocoderCalls, beforeGeocoder);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId } }), 0);
  assert.equal(await db.bookingEvent.count({ where: { bookingId } }), 0);
  assert.equal(await db.notification.count({ where: { userId: { in: users } } }), 0);
});
