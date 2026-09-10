import assert from "node:assert/strict";
import test from "node:test";
import { cachedEta, etaCacheKey, quantise, resetEtaCache } from "../lib/route-cache";

const base = { bookingId: "job", stage: "ASSIGNED", lat: -29.85712, lng: 31.02349 };

test("GPS jitter under about 110 m reuses one routing key", () => {
  assert.equal(quantise(-29.85712), -29.857);
  assert.equal(etaCacheKey(base), etaCacheKey({ ...base, lat: -29.85744, lng: 31.02301 }));
  assert.notEqual(etaCacheKey(base), etaCacheKey({ ...base, lat: -29.8601 }));
  assert.notEqual(etaCacheKey(base), etaCacheKey({ ...base, stage: "IN_PROGRESS" }));
});

test("a polled ETA is computed once inside the fresh window", async () => {
  resetEtaCache();
  let calls = 0;
  const compute = async () => { calls++; return 7; };
  const start = 1_000_000;
  const first = await cachedEta("k", compute, start);
  assert.deepEqual(first, { etaMin: 7, ageSeconds: 0, fresh: true });
  const second = await cachedEta("k", compute, start + 10_000);
  assert.deepEqual(second, { etaMin: 7, ageSeconds: 10, fresh: true });
  assert.equal(calls, 1);
  const third = await cachedEta("k", compute, start + 30_000);
  assert.equal(calls, 2);
  assert.deepEqual(third, { etaMin: 7, ageSeconds: 0, fresh: true });
});

test("a routing failure degrades to the last answer and labels it", async () => {
  resetEtaCache();
  const start = 2_000_000;
  await cachedEta("k", async () => 12, start);
  const degraded = await cachedEta("k", async () => { throw new Error("Mapbox down"); }, start + 60_000);
  assert.deepEqual(degraded, { etaMin: 12, ageSeconds: 60, fresh: false });
});

test("a routing failure with nothing cached returns no estimate", async () => {
  resetEtaCache();
  assert.equal(await cachedEta("k", async () => { throw new Error("Mapbox down"); }), null);
});

test("an expired fallback is dropped rather than shown", async () => {
  resetEtaCache();
  const start = 3_000_000;
  await cachedEta("k", async () => 5, start);
  const expired = await cachedEta("k", async () => { throw new Error("Mapbox down"); }, start + 6 * 60_000);
  assert.equal(expired, null);
});

test("an invalid route duration is never cached", async () => {
  resetEtaCache();
  assert.equal(await cachedEta("k", async () => Number.NaN), null);
  assert.equal(await cachedEta("k", async () => -3), null);
});
