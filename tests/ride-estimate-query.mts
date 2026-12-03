import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../app/api/ride/estimate/route";

const endpoint = "https://nowww.example/api/ride/estimate";
const route = { pickupLat: "-30.206", pickupLng: "30.797", dropoffLat: "-30.277", dropoffLng: "30.752" };

test("GET requires four nonblank, finite coordinates in geographic bounds", async () => {
  for (const field of Object.keys(route) as (keyof typeof route)[]) {
    for (const value of [null, "", "  ", "unknown", "Infinity", field.endsWith("Lat") ? "-91" : "181"]) {
      const query = new URLSearchParams(route);
      if (value === null) query.delete(field);
      else query.set(field, value);
      const response = await GET(new Request(endpoint + "?" + query));
      assert.equal(response.status, 400, field + "=" + value);
      assert.equal((await response.json()).quotes, undefined);
    }
  }
});

test("GET and POST price the same valid route as a nonbookable ZAR estimate", async () => {
  const get = await GET(new Request(endpoint + "?" + new URLSearchParams(route)));
  const post = await POST(new Request(endpoint, {
    method: "POST",
    body: JSON.stringify({
      pickup: { lat: Number(route.pickupLat), lng: Number(route.pickupLng) },
      dropoff: { lat: Number(route.dropoffLat), lng: Number(route.dropoffLng) },
    }),
  }));
  assert.equal(get.status, 200);
  assert.equal(post.status, 200);
  const g = await get.json();
  const p = await post.json();
  assert.equal(g.bookable, false);
  assert.equal(p.bookable, false);
  assert.deepEqual(g.metrics, p.metrics);
  assert.ok(g.quotes.length > 0);
  for (const q of g.quotes) {
    const match = p.quotes.find((item: { productId: string }) => item.productId === q.productId);
    assert.deepEqual(q.fare, match?.fare);
    assert.equal(q.fare.currency, "ZAR");
    assert.ok(q.fare.total > 0);
  }
});

test("zero is a coordinate when the caller supplies it explicitly", async () => {
  const query = new URLSearchParams({ ...route, pickupLng: "0", dropoffLng: "0.01" });
  assert.equal((await GET(new Request(endpoint + "?" + query))).status, 200);
});

test("routes outside the tariff range receive an actionable client error on both methods", async () => {
  const get = await GET(new Request(endpoint + "?pickupLat=-34&pickupLng=18&dropoffLat=-26&dropoffLng=28"));
  const post = await POST(new Request(endpoint, {
    method: "POST", body: JSON.stringify({ pickup: { lat: -34, lng: 18 }, dropoff: { lat: -26, lng: 28 } }),
  }));
  for (const response of [get, post]) {
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /outside the supported fare range/);
  }
});
