import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", NOWWW_MAX_TRIP_KM: "10" });
// In-memory catalogue only: no database, routing provider or deliveries.
const base = {
  id: "boundary-store", businessName: "Boundary Store", services: ["GROCERY"],
  proposalOnly: false, featured: false, logoUrl: null, logoOnDark: false,
  products: [{ id: "item", name: "Milk", available: true }], _count: { products: 1 },
};
// At this distance the road factor is 1.35. Construct a route just outside
// the 10 km limit which displays as 10.0 km after presentation rounding.
const point = (roadKm: number) => ({ lat: -30 + (roadKm / 1.35 / 6371) * (180 / Math.PI), lng: 30 });
let pickup: unknown = point(10.04);
Object.assign(globalThis, { prisma: { vendor: { findMany: async () => [{ ...base, user: { name: "Operator", address: pickup } }] } } });
const { GET } = await import("../app/api/vendors/catalog/route");
const request = (query: string) => new Request("http://localhost/api/vendors/catalog" + query);

test("coverage uses unrounded distance even when the displayed distance equals the limit", async () => {
  pickup = point(10.04);
  const list = await (await GET(request("?lat=-30&lng=30"))).json();
  assert.equal(list.count, 0);
  const direct = await (await GET(request("?lat=-30&lng=30&merchant=boundary-store"))).json();
  assert.equal(direct.merchants[0].distanceKm, 10);
  assert.equal(direct.merchants[0].deliversToYou, false);
  assert.equal(direct.merchants[0].distanceIsEstimate, true);
  assert.equal(direct.coverageBasis, "estimated-road-distance");
  assert.match(direct.coverageNotice, /checked when you review/);
});

test("within-radius listings and location-free browsing remain available", async () => {
  pickup = point(9.96);
  const nearby = await (await GET(request("?lat=-30&lng=30"))).json();
  assert.equal(nearby.count, 1);
  assert.equal(nearby.merchants[0].deliversToYou, true);
  pickup = null;
  const located = await (await GET(request("?lat=-30&lng=30"))).json();
  assert.equal(located.count, 0);
  const browse = await (await GET(request(""))).json();
  assert.equal(browse.count, 1);
  assert.equal(browse.merchants[0].deliversToYou, null);
});
