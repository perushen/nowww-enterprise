import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, {
  NODE_ENV: "test",
  PAYMENT_PROVIDER: "stripe",
  STRIPE_SECRET_KEY: "sk_test_synthetic",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic",
  NOAH_QUOTE_SECRET: "local-fixture-only-".repeat(3),
});
Object.assign(globalThis, { prisma: { driver: { findMany: async () => [] } } });
const { fareForDistance } = await import("../lib/ride/tariffs");
const { fareOptions, prepareTransport, signTransport, verifyTransport } = await import("../lib/transport");

const pickup = { address: "Synthetic pickup", lat: -30.2, lng: 30.8 };
const dropoff = { address: "Synthetic destination", lat: -30.23, lng: 30.83 };
const rides = [
  ["go", 955, 10750, 3500],
  ["comfort", 1555, 17350, 4800],
  ["xl", 2555, 28350, 7500],
  ["black", 2200, 26500, 14000],
  ["moto", 650, 7300, 2500],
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
  assert.equal(parcel.fare?.version, "nowww-interim-2026-09-08");
});

test("fractional road distance is rounded to cents once for each revised tier", () => {
  assert.equal(fareForDistance(3.725, "go").distanceCents, 3557);
  assert.equal(fareForDistance(3.725, "comfort").distanceCents, 5792);
  assert.equal(fareForDistance(3.725, "xl").distanceCents, 9517);
});
