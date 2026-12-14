import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "sk_test_fixture", NOAH_QUOTE_SECRET: "x".repeat(40), NEXT_PUBLIC_MAPBOX_TOKEN: "pk.private-test-token" });
Object.assign(globalThis, { prisma: { driver: { findMany: async () => [] } } });
const { roadRoute, prepareTransport, signTransport, verifyTransport } = await import("../lib/transport");
const pickup = { address: "Pickup", lat: -29.85, lng: 31.02 };
const dropoff = { address: "Destination", lat: -29.75, lng: 31.02 };
const originalFetch = globalThis.fetch;
const originalMax = process.env.NOWWW_MAX_TRIP_KM;
test.after(() => {
  globalThis.fetch = originalFetch;
  if (originalMax === undefined) delete process.env.NOWWW_MAX_TRIP_KM;
  else process.env.NOWWW_MAX_TRIP_KM = originalMax;
});

test("transport routing failures do not expose provider URLs or tokens", async () => {
  globalThis.fetch = async (url) => { throw new Error(`Request failed: ${url}`); };
  await assert.rejects(roadRoute(pickup, dropoff), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, "Road routing is unavailable. Please try again.");
    assert.equal(error.message.includes("pk.private-test-token"), false);
    return true;
  });
});

test("invalid maximum distance configuration cannot remove the service limit", async () => {
  process.env.NOWWW_MAX_TRIP_KM = "not-a-number";
  globalThis.fetch = async () => new Response(JSON.stringify({ routes: [{
    distance: 60000, duration: 4000,
    geometry: { type: "LineString", coordinates: [[31.02, -29.85], [31.02, -29.75]] },
  }] }));
  await assert.rejects(roadRoute(pickup, dropoff), { name: "ValidationError", message: /outside the configured service distance/ });
});

test("road coverage errors tell a rider to edit the trip, while provider failures stay generic", async () => {
  await assert.rejects(roadRoute(pickup, pickup), { name: "ValidationError", message: /must be different/ });
  for (const code of ["NoRoute", "NoSegment"]) {
    globalThis.fetch = async () => Response.json({ code, routes: [] });
    await assert.rejects(roadRoute(pickup, dropoff), { name: "ValidationError", message: /another pickup or destination/ });
  }
  globalThis.fetch = async () => new Response(null, { status: 503 });
  await assert.rejects(roadRoute(pickup, dropoff), { name: "Error", message: /routing is unavailable/ });
});

test("a fare requires a usable road line even when the provider supplies distance and duration", async () => {
  for (const geometry of [
    { type: "Point", coordinates: [31, -30] },
    { type: "LineString", coordinates: [] },
    { type: "LineString", coordinates: [[31, -30]] },
    { type: "LineString", coordinates: [[31, -30], [31, 100]] },
    { type: "LineString", coordinates: [[31, -30], ["31", -30]] },
  ]) {
    globalThis.fetch = async () => Response.json({ code: "Ok", routes: [{ distance: 12500, duration: 900, geometry }] });
    await assert.rejects(prepareTransport("synthetic-rider", { service: "RIDE", pickup, dropoff }), /No drivable route/);
  }
});

test("one synthetic road response prices and signs the rider's selected Go trip", async () => {
  process.env.NOWWW_MAX_TRIP_KM = "50";
  const geometry = { type: "LineString", coordinates: [[31.02, -29.85], [31.02, -29.75]] };
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return Response.json({ code: "Ok", routes: [{ distance: 12500, duration: 900, geometry }] });
  };
  const quote = await prepareTransport("synthetic-rider", { service: "RIDE", productId: "go", pickup, dropoff });
  const signed = verifyTransport(signTransport(quote), "synthetic-rider");
  assert.equal(requests, 1);
  assert.deepEqual(signed.route, { distanceKm: 12.5, durationMin: 15, geometry });
  assert.equal(signed.totalCents, 13138);
  assert.equal(signed.testMode, true);
  assert.equal(signed.availableDrivers, 0);
  assert.equal(signed.productId, "go");
});
