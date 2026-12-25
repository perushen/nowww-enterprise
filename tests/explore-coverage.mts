import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", NOWWW_MAX_TRIP_KM: "10", NOWWW_PILOT_MERCHANT_SCOPE: "all" });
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
let reads = 0;
Object.assign(globalThis, { prisma: { vendor: { findMany: async () => { reads++; return [{ ...base, user: { name: "Operator", address: pickup } }]; } } } });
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

test("invalid or ambiguous shopper coordinates reject before any catalogue read", async () => {
  const before = reads;
  for (const query of [
    "?lat=&lng=30", "?lat=%20&lng=30", "?lat=-30", "?lng=30", "?lat=-30&lng=",
    "?lat=0&lng=0", "?lat=0x20&lng=30", "?lat=-3e1&lng=30",
    "?lat=-30&lat=-31&lng=30", "?lat=-30&lng=30&lng=31", "?lat=91&lng=30",
    "?lat=-30&lng=181", "?lat=Infinity&lng=30",
  ]) {
    const result = await GET(request(query));
    assert.equal(result.status, 400, query);
    const body = await result.json();
    assert.match(body.error, /location/i, query);
  }
  assert.equal(reads, before);
});

test("invalid saved merchant coordinates never produce an estimated distance", async () => {
  for (const value of [
    { lat: 0, lng: 0 }, { lat: 91, lng: 30 }, { lat: -30, lng: 181 },
    { lat: "-30", lng: 30 }, { lat: -30, lng: null }, { lat: Infinity, lng: 30 },
  ]) {
    pickup = value;
    const direct = await (await GET(request("?lat=-30&lng=30&merchant=boundary-store"))).json();
    assert.equal(direct.merchants[0].distanceKm, null, JSON.stringify(value));
    assert.equal(direct.merchants[0].deliversToYou, null, JSON.stringify(value));
    const list = await (await GET(request("?lat=-30&lng=30"))).json();
    assert.equal(list.count, 0);
  }
});

test("location-free browsing and valid decimal coordinates remain different", async () => {
  pickup = point(5);
  const unlocated = await (await GET(request(""))).json();
  assert.equal(unlocated.located, false);
  assert.equal(unlocated.merchants[0].deliversToYou, null);
  const located = await (await GET(request("?lat=-30.0000&lng=30.0"))).json();
  assert.equal(located.located, true);
  assert.equal(located.merchants[0].deliversToYou, true);
});
