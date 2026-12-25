import assert from "node:assert/strict";
import test from "node:test";
import { syntheticLivePayment } from "./support/verified-live-payment";

// Isolated: no database. Proves that a wave of offers has a deadline, that a
// live wave makes the job exclusive to the drivers holding an offer, that a
// lapsed wave reopens the job, and that dispatch eventually gives up and
// refunds instead of pretending a driver is coming.
Object.assign(process.env, {
  NODE_ENV: "test",
  NOWWW_OFFER_TTL_SECONDS: "45",
  NOWWW_DISPATCH_MAX_SECONDS: "600",
  NOWWW_DISPATCH_RADIUS_KM: "15",
  NOWWW_DISPATCH_MAX_RADIUS_KM: "25",
  NOWWW_OFFERS_PER_WAVE: "3",
});

type Row = Record<string, unknown>;
const pickup = { address: "Store", lat: -29.85, lng: 31.02 };

let booking: Row;
let drivers: Row[];
let offers: Row[];
let notifications: Row[];
let events: Row[];

/** Roughly a kilometre of latitude, for placing drivers at a known distance. */
const km = 0.009;

function reset() {
  booking = {
    ...syntheticLivePayment("order",12000,"PENDING"),userId: "customer", type: "GROCERY",
    paymentStatus: "PAID", dispatchReady: true, driverId: null,
    fulfillment: "delivery", pickup, aiAgentLog: null,
    dispatchWave: 0, dispatchOpenedAt: null, total: 120, totalCents: 12000,
  };
  drivers = [
    { id: "near", userId: "u-near", currentLat: pickup.lat + km, currentLng: pickup.lng },
    { id: "mid", userId: "u-mid", currentLat: pickup.lat + km * 5, currentLng: pickup.lng },
    { id: "edge", userId: "u-edge", currentLat: pickup.lat + km * 14, currentLng: pickup.lng },
    { id: "outside", userId: "u-outside", currentLat: pickup.lat + km * 40, currentLng: pickup.lng },
  ].map((d) => ({ ...d, locationUpdatedAt: new Date(), locationAccuracy: 10 }));
  offers = [];
  notifications = [];
  events = [];
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("gt" in op) return (row[key] as Date) > (op.gt as Date);
      if ("lte" in op) return (row[key] as Date) <= (op.lte as Date);
      if ("not" in op) return row[key] !== op.not;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      return true;
    }
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    pushDevice: { findMany: async () => [] },
    booking: {
      findUnique: async () => structuredClone(booking),
      findMany: async () => [structuredClone(booking)],
      update: async ({ data }: { data: Row }) => { Object.assign(booking, data); return booking; },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        if (!matches(booking, where)) return { count: 0 };
        Object.assign(booking, data);
        return { count: 1 };
      },
    },
    driver: { findMany: async () => structuredClone(drivers) },
    dispatchOffer: {
      findMany: async ({ where }: { where: Row }) => offers.filter((o) => matches(o, where)),
      createMany: async ({ data }: { data: Row[] }) => {
        let count = 0;
        for (const row of data) {
          const clash = offers.some(
            (o) => o.bookingId === row.bookingId && o.driverId === row.driverId && o.wave === row.wave,
          );
          if (clash) continue;
          offers.push({ ...row, status: "OFFERED", offeredAt: new Date() });
          count++;
        }
        return { count };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = offers.filter((o) => matches(o, where));
        hit.forEach((o) => Object.assign(o, data));
        return { count: hit.length };
      },
    },
    bookingEvent: {
      create: async ({ data }: { data: Row }) => { events.push(data); return data; },
      findFirst: async () => null,
    },
    notification: {
      create: async ({ data }: { data: Row }) => { notifications.push(data); return data; },
      createMany: async ({ data }: { data: Row[] }) => { notifications.push(...data); return { count: data.length }; },
    },
    ledgerEntry: { createMany: async () => ({ count: 0 }), findMany: async () => [] },
  },
});

const fakeDb = (globalThis as unknown as { prisma: Record<string, unknown> }).prisma;
fakeDb.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeDb);

const dispatch = await import("../lib/dispatch-offers");
const config = await import("../lib/pilot-config");

const live = () => offers.filter((o) => o.status === "OFFERED" && (o.expiresAt as Date) > new Date());

test("a wave reaches the nearest drivers in range, capped, with a deadline", async () => {
  reset();
  const result = await dispatch.openWave("order");
  assert.equal(result.offered, 3, "the per-wave cap is honoured");
  assert.deepEqual(offers.map((o) => o.driverId), ["near", "mid", "edge"], "nearest first");
  assert.equal(offers.some((o) => o.driverId === "outside"), false, "outside the radius");
  for (const offer of offers) {
    const ttl = (offer.expiresAt as Date).getTime() - Date.now();
    assert.ok(ttl > 40_000 && ttl <= 45_000, "every offer carries the configured deadline");
  }
  assert.equal(booking.dispatchWave, 1);
  assert.ok(booking.dispatchOpenedAt, "the dispatch budget starts on the first wave");
});

test("only the offered drivers are notified", async () => {
  reset();
  await dispatch.openWave("order");
  assert.deepEqual(notifications.map((n) => n.userId).sort(), ["u-edge", "u-mid", "u-near"]);
  assert.equal(notifications.every((n) => n.type === "JOB_OFFER"), true);
});

test("while a wave is live the job belongs to the offered drivers", async () => {
  reset();
  await dispatch.openWave("order");
  assert.equal(await dispatch.mayClaim("order", "near"), true);
  assert.equal(await dispatch.mayClaim("order", "outside"), false);
});

test("a lapsed wave reopens the job to anyone eligible", async () => {
  reset();
  await dispatch.openWave("order");
  assert.equal(await dispatch.mayClaim("order", "outside"), false);

  const expired = await dispatch.expireLapsedOffers(new Date(Date.now() + 60_000));
  assert.equal(expired, 3);
  assert.equal(live().length, 0);
  // A failed wave must not become a dead end.
  assert.equal(await dispatch.mayClaim("order", "outside"), true);
});

test("a second wave is not opened while the first is still live", async () => {
  reset();
  await dispatch.openWave("order");
  const second = await dispatch.openWave("order");
  assert.equal(second.offered, 0);
  assert.match(second.reason, /still live/);
  assert.equal(booking.dispatchWave, 1);
});

test("a later wave reaches further, but never past the maximum", () => {
  assert.equal(config.waveRadiusKm(1), 15);
  assert.equal(config.waveRadiusKm(2), 22.5);
  assert.equal(config.waveRadiusKm(3), 25, "clamped to the configured maximum");
  assert.equal(config.waveRadiusKm(99), 25);
});

test("a claimed job supersedes the other offers rather than leaving them dangling", async () => {
  reset();
  await dispatch.openWave("order");
  const superseded = await dispatch.settleOffersOnClaim("order", "mid");
  assert.equal(superseded, 2);
  assert.equal(offers.find((o) => o.driverId === "mid")!.status, "ACCEPTED");
  assert.deepEqual(
    offers.filter((o) => o.driverId !== "mid").map((o) => o.status),
    ["SUPERSEDED", "SUPERSEDED"],
  );
});

test("declining is recorded, and cannot be faked without an offer", async () => {
  reset();
  await dispatch.openWave("order");
  assert.equal(await dispatch.rejectOffer("order", "near"), 1);
  assert.equal(offers.find((o) => o.driverId === "near")!.status, "REJECTED");
  assert.equal(await dispatch.rejectOffer("order", "outside"), 0, "no offer, nothing to decline");
});

test("an unpaid or already assigned booking is never offered", async () => {
  reset();
  booking.paymentStatus = "UNPAID";
  assert.equal((await dispatch.openWave("order")).offered, 0);
  reset();
  booking.driverId = "near";
  assert.equal((await dispatch.openWave("order")).offered, 0);
  reset();
  booking.dispatchReady = false;
  assert.equal((await dispatch.openWave("order")).offered, 0);
  assert.equal(offers.length, 0);
});

test("a wave that finds nobody still advances, so the radius can widen", async () => {
  reset();
  drivers = [];
  const result = await dispatch.openWave("order");
  assert.equal(result.offered, 0);
  assert.match(result.reason, /no eligible driver/);
  assert.equal(booking.dispatchWave, 1, "the attempt counts even though it found no one");
});

test("dispatch is exhausted once the budget is spent", () => {
  const now = Date.now();
  assert.equal(config.dispatchExhausted(null, now), false, "not dispatching yet is not overdue");
  assert.equal(config.dispatchExhausted(new Date(now - 60_000), now), false);
  assert.equal(config.dispatchExhausted(new Date(now - 601_000), now), true);
});

test("a merchant is overdue only after its whole window", () => {
  const now = Date.now();
  assert.equal(config.merchantOverdue(null, now), false);
  assert.equal(config.merchantOverdue(new Date(now - 60_000), now), false);
  assert.equal(config.merchantOverdue(new Date(now - 601_000), now), true);
});

test("nonsense configuration falls back to the documented defaults", () => {
  const original = { ...process.env };
  Object.assign(process.env, {
    NOWWW_OFFER_TTL_SECONDS: "-5",
    NOWWW_DISPATCH_MAX_SECONDS: "not-a-number",
    NOWWW_OFFERS_PER_WAVE: "0",
  });
  const c = config.pilotConfig();
  assert.equal(c.offerTtlSeconds, 45);
  assert.equal(c.dispatchMaxSeconds, 600);
  assert.equal(c.offersPerWave, 5);
  Object.assign(process.env, original);
});


test("concurrent dispatch workers open one wave and notify each candidate once", async () => {
  reset();
  const results = await Promise.all([dispatch.openWave("order"), dispatch.openWave("order")]);
  assert.deepEqual(results.map(r => r.offered).sort(), [0, 3]);
  assert.equal(booking.dispatchWave, 1);
  assert.equal(offers.length, 3);
  assert.equal(notifications.length, 3);
  assert.equal(events.length, 1);
});

test("an expired offer cannot be declined as if it were still live", async () => {
  reset();
  await dispatch.openWave("order");
  assert.equal(await dispatch.rejectOffer("order", "near", new Date(Date.now() + 60_000)), 0);
  assert.equal(events.filter(e => e.event === "DRIVER_RELEASED").length, 0);
});

test("a historical paid state with missing provenance never opens a driver wave",async()=>{
 reset();booking.paymentEvents=[];
 const outcome=await dispatch.openWave("order");
 assert.equal(outcome.offered,0);assert.match(outcome.reason??"",/reconciliation/);assert.equal(offers.length,0);assert.equal(notifications.length,0);
});
