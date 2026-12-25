import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, {
  NODE_ENV: "test",
  PAYMENT_PROVIDER: "stripe",
  STRIPE_SECRET_KEY: "sk_test_synthetic",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic",
  NOAH_QUOTE_SECRET: "local-fixture-only-".repeat(3),
});
let downstreamCalls = 0;
const existingBooking:Record<string,unknown> = { id: "trip_legacy-existing", userId: "rider", status: "PENDING", paymentStatus: "UNPAID" };
Object.assign(globalThis, { prisma: {
  driver: { findMany: async () => { downstreamCalls++; return []; } },
  booking: { findUnique: async ({where}:{where:{id:string}}) => where.id === existingBooking.id ? existingBooking : null },
} });
const { fareForDistance } = await import("../lib/ride/tariffs");
const { confirmTransport, fareOptions, prepareTransport, signTransport, verifyTransport } = await import("../lib/transport");

const { quoteAllProducts, quoteProduct } = await import("../lib/ride/pricing");
const { getRideProduct } = await import("../lib/ride/products");

const pickup = { address: "Synthetic pickup", lat: -30.2, lng: 30.8 };
const dropoff = { address: "Synthetic destination", lat: -30.23, lng: 30.83 };
const rides = [
  ["go", 955, 10750, 3500],
  ["comfort", 1555, 17350, 4800],
  ["xl", 2555, 28350, 7500],
] as const;

test("signed quotes and the comparison cards charge the specified rates on measured road distance", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.hostname, "api.mapbox.com");
    return Response.json({ routes: [{
      distance: 10000, duration: 950,
      geometry: { type: "LineString", coordinates: [[30.8, -30.2], [30.83, -30.23]] },
    }] });
  });
  const cards = new Map(fareOptions(10, "RIDE").map(x => [x.productId, x.totalCents]));
  assert.deepEqual([...cards.keys()], ["go", "comfort", "xl"]);
  for (const [productId, rate, total, minimum] of rides) {
    const quote = await prepareTransport("rider", { pickup, dropoff, service: "RIDE", productId });
    assert.equal(quote.testMode, true);
    assert.equal(quote.route.distanceKm, 10);
    assert.equal(quote.fare?.perKmCents, rate, productId);
    assert.equal(quote.fare?.distanceCents, rate * 10, productId);
    assert.equal(quote.totalCents, total, productId);
    assert.equal(cards.get(productId), total, productId);
    assert.equal(verifyTransport(signTransport(quote), "rider").totalCents, total, productId);
    assert.equal(fareForDistance(0.1, productId).totalCents, minimum, productId);
  }
  const parcel = await prepareTransport("rider", { pickup, dropoff, service: "DELIVERY", productId: "xl" });
  assert.equal(parcel.totalCents, 7700);
  assert.equal(parcel.fare?.perKmCents, 650);
  assert.deepEqual(fareOptions(10, "DELIVERY"), []);
  assert.equal(parcel.fare?.version, "nowww-interim-2026-09-08");
});

test("fractional road distance is rounded to cents once for each revised tier", () => {
  assert.equal(fareForDistance(3.725, "go").distanceCents, 3557);
  assert.equal(fareForDistance(3.725, "comfort").distanceCents, 5792);
  assert.equal(fareForDistance(3.725, "xl").distanceCents, 9517);
});

test("retired and unknown products cannot quote or create new rides; existing bookings keep their signed retry", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("A rejected category must not fetch a road route"); });
  const before = downstreamCalls;
  for (const productId of ["black", "moto", "unknown"]) {
    await assert.rejects(prepareTransport("rider", { pickup, dropoff, service: "RIDE", productId }), /Choose nowww Go, Comfort or XL/);
    assert.equal(quoteProduct(productId, pickup, dropoff), null);
  }
  const active = quoteAllProducts(pickup, dropoff).quotes.map(q => q.productId);
  assert.deepEqual(active, ["go", "comfort", "xl"]);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(downstreamCalls, before);
  assert.equal(getRideProduct("black")?.shortName, "Black");
  assert.equal(getRideProduct("moto")?.shortName, "Moto");

  const legacy = {
    kind: "transport" as const, userId: "rider", service: "RIDE" as const, productId: "black",
    pickup, dropoff, testMode: true, availableDrivers: 1, totalCents: 14000, expiresAt: Date.now()+10000,
    route: { distanceKm: 3, durationMin: 10, geometry: {
      type: "LineString" as const, coordinates: [[30.8,-30.2],[30.83,-30.23]] as [number,number][],
    } },
  };
  Object.assign(existingBooking,{type:"RIDE",totalCents:legacy.totalCents,total:legacy.totalCents/100,currency:"zar",vendorId:null,fulfillment:"delivery",pickup,dropoff,aiAgentLog:{source:"transport",productId:"black",fare:null,route:legacy.route,totalCents:legacy.totalCents,transportCents:legacy.totalCents,testMode:true}});
  const existing = verifyTransport(signTransport({...legacy,id:"legacy-existing"}),"rider");
  const newRequest = verifyTransport(signTransport({...legacy,id:"legacy-new"}),"rider");
  assert.equal(await confirmTransport(existing), existingBooking);
  await assert.rejects(confirmTransport(newRequest), /ride category is no longer available/);
  assert.equal(downstreamCalls, before);
});
