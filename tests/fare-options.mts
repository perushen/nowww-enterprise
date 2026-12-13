import assert from "node:assert/strict";
import test from "node:test";

/**
 * Prices for every tier, off one measured route.
 *
 * The point is to show what each ride costs without asking for separate quotes and
 * paying Mapbox for five routes. The thing that has to stay true is that these
 * are not a second, looser pricing path: each one must be the number a real
 * quote for that tier would produce, and none of them may end up inside the
 * signed payload, because confirmTransport charges quote.totalCents straight
 * from it and never re-derives the fare.
 */
Object.assign(process.env, { NODE_ENV: "test", NOAH_QUOTE_SECRET: "y".repeat(40) });

const { fareOptions, signTransport, verifyTransport } = await import("../lib/transport.js");
const { fareForDistance } = await import("../lib/ride/tariffs.js");
const { RIDE_PRODUCTS } = await import("../lib/ride/products.js");

test("every tier is priced, and by the same function a quote uses", () => {
  for (const km of [0.4, 3.2, 16.4, 87.9, 999]) {
    const options = fareOptions(km, "RIDE");
    assert.equal(options.length, RIDE_PRODUCTS.length, `only ${options.length} tiers priced at ${km}km`);
    for (const option of options) {
      // Not "close to" and not recomputed differently: identical.
      assert.equal(
        option.totalCents,
        fareForDistance(km, option.productId, "RIDE").totalCents,
        `${option.productId} at ${km}km disagrees with the tariff`,
      );
    }
  }
});

test("a parcel has no tiers to choose between", () => {
  assert.deepEqual(fareOptions(16.4, "DELIVERY"), []);
});

test("an unpriceable route yields nothing rather than a zero or a throw", () => {
  // fareForDistance refuses a distance of zero or over 1000km. A quote that has
  // already succeeded must not be turned into a 500 by this.
  for (const km of [0, -1, 1001, NaN, Infinity]) {
    assert.doesNotThrow(() => fareOptions(km, "RIDE"), `threw at ${km}`);
    assert.deepEqual(fareOptions(km, "RIDE"), [], `priced something at ${km}`);
  }
});

test("the minimum fare is applied per tier, not once", () => {
  // A 400m trip is under every tier's minimum, so each total is that tier's own
  // minimum rather than a shared floor.
  const options = fareOptions(0.4, "RIDE");
  for (const option of options) {
    const product = RIDE_PRODUCTS.find((p) => p.id === option.productId)!;
    assert.equal(option.totalCents, Math.round(product.pricing.minimum * 100), `${option.productId} did not use its own minimum`);
  }
  // And they are genuinely different numbers, so this is not vacuous.
  assert.equal(new Set(options.map((o) => o.totalCents)).size, options.length);
});

test("prices rise with distance and Moto is never the dearest", () => {
  const short = fareOptions(2, "RIDE");
  const long = fareOptions(30, "RIDE");
  for (const option of long) {
    const same = short.find((o) => o.productId === option.productId)!;
    assert.ok(option.totalCents > same.totalCents, `${option.productId} did not increase with distance`);
  }
  const dearest = long.reduce((a, b) => (a.totalCents > b.totalCents ? a : b));
  assert.notEqual(dearest.productId, "moto");
});

test("the options are NOT part of what gets signed", () => {
  // The assertion that matters for money. confirmTransport takes totalCents from
  // the signed payload without re-deriving it, so that payload decides how much
  // moves. A display convenience has no business inside it.
  const quote = {
    kind: "transport" as const,
    id: "22222222-2222-2222-2222-222222222222",
    userId: "rider",
    expiresAt: Date.now() + 600_000,
    service: "RIDE" as const,
    productId: "go",
    pickup: { address: "10 Main Road, Johannesburg", lat: -26.2041, lng: 28.0473 },
    dropoff: { address: "OR Tambo", lat: -26.1367, lng: 28.246 },
    route: { distanceKm: 16.4, durationMin: 24, geometry: { type: "LineString" as const, coordinates: [[28.0473, -26.2041], [28.246, -26.1367]] as [number, number][] } },
    totalCents: 16780,
    testMode: true,
    availableDrivers: 2,
  };

  const token = signTransport(quote);
  const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());
  assert.equal("options" in payload, false, "the options were signed");
  assert.equal(payload.totalCents, 16780, "the payable amount changed shape");

  // And a round trip still yields a usable quote with no options on it.
  const back = verifyTransport(token, "rider");
  assert.equal("options" in back, false);
  assert.equal(back.totalCents, 16780);
  assert.equal(back.productId, "go");
});

test("the quoted tier's option equals the quote's own total", () => {
  // If these ever disagreed, a card would show one price and the review block
  // another for the same tier and the same route.
  const km = 16.4;
  const quoted = fareForDistance(km, "comfort", "RIDE").totalCents;
  const fromOptions = fareOptions(km, "RIDE").find((o) => o.productId === "comfort")!.totalCents;
  assert.equal(fromOptions, quoted);
});
