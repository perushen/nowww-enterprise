import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.private-test-token" });
Object.assign(globalThis, { prisma: {} });
const { roadRoute } = await import("../lib/transport");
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
  await assert.rejects(roadRoute(pickup, dropoff), /outside the configured service distance/);
});
