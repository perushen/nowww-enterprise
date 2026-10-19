import assert from "node:assert/strict";
import test from "node:test";

/**
 * What Live ops tells the one operator watching the pilot.
 *
 * Isolated: no database. The route reads through an in-memory Prisma that
 * honours the filters the route actually sends, so a filter that is wrong
 * (a cancelled order listed as preparing, an unapproved General counted as on
 * shift) fails here rather than on the desk.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_LOCATION_FRESHNESS_SECONDS: "30" });
delete process.env.ADMIN_REQUIRE_AUTH;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
delete process.env.CRON_SECRET;
delete process.env.PAYMENT_PROVIDER;

type Row = Record<string, unknown>;

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
const at = { lat: -30.2, lng: 30.79 };

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (key === "NOT" || key === "OR" || key === "events") return true;
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("lt" in op) return (row[key] as Date) < (op.lt as Date);
      if ("gt" in op) return typeof row[key] === "string" ? String(row[key]) > String(op.gt) : (row[key] as Date) > (op.gt as Date);
      if ("startsWith" in op) return String(row[key] ?? "").startsWith(String(op.startsWith));
      return true;
    }
    return row[key] === value;
  });
}

let bookings: Row[];
let drivers: Row[];
let vendors: Row[];
let heartbeats: Row[];

const store = { businessName: "Umkomaas Spar" };
const customer = { name: "Thandi" };

function booking(id: string, extra: Row): Row {
  return {
    id, type: "GROCERY", status: "PENDING", paymentStatus: "PAID", merchantStatus: "NOT_REQUIRED",
    fulfillment: "delivery", dispatchReady: false, driverId: null, driver: null,
    total: 100, totalCents: 10000, currency: "zar", pickup: { address: "Spar" }, dropoff: { address: "Home" },
    createdAt: ago(3600), paidAt: ago(3000), lifecycleUpdatedAt: ago(600), dispatchOpenedAt: null, dispatchWave: 0,
    pickupVerified: false, user: customer, vendor: store,
    ...extra,
  };
}

function reset() {
  bookings = [
    booking("preparing-1", { merchantStatus: "PREPARING", lifecycleUpdatedAt: ago(420) }),
    booking("preparing-cancelled", { merchantStatus: "PREPARING", status: "CANCELLED" }),
    booking("preparing-unpaid", { merchantStatus: "PREPARING", paymentStatus: "UNPAID", createdAt: ago(60) }),
    booking("collect-1", { fulfillment: "collection", merchantStatus: "READY", status: "ARRIVED", lifecycleUpdatedAt: ago(900) }),
    booking("unpaid-old", { paymentStatus: "UNPAID", createdAt: ago(20 * 60), vendor: null, type: "RIDE" }),
    booking("failed-old", { paymentStatus: "FAILED", createdAt: ago(40 * 60) }),
    booking("pending-new", { paymentStatus: "PENDING", createdAt: ago(5 * 60) }),
    booking("unpaid-cancelled", { paymentStatus: "UNPAID", status: "CANCELLED", createdAt: ago(3 * 3600) }),
    booking("dispatch-1", { merchantStatus: "READY", dispatchReady: true, dispatchOpenedAt: ago(60) }),
  ];
  drivers = [
    { id: "g-fresh", status: "ONLINE", approvalStatus: "APPROVED", vehicle: "Polo", plate: "ND1", rideProduct: "go",
      currentLat: at.lat, currentLng: at.lng, locationUpdatedAt: ago(10), locationAccuracy: 12, user: { name: "Sipho", documents: [] } },
    // 45s old: fresh under the 90s default, stale under the 30s this suite sets.
    { id: "g-stale", status: "BUSY", approvalStatus: "APPROVED", vehicle: "Corolla", plate: null, rideProduct: "go",
      currentLat: at.lat, currentLng: at.lng, locationUpdatedAt: ago(45), locationAccuracy: 12, user: { name: "Lwazi", documents: [] } },
    { id: "g-unapproved", status: "ONLINE", approvalStatus: "SUBMITTED", vehicle: "Bakkie", plate: null, rideProduct: "go",
      currentLat: at.lat, currentLng: at.lng, locationUpdatedAt: ago(5), locationAccuracy: 5, user: { name: "Applicant", documents: [] } },
    { id: "g-offline", status: "OFFLINE", approvalStatus: "APPROVED", vehicle: "Kia", plate: null, rideProduct: "go",
      currentLat: null, currentLng: null, locationUpdatedAt: null, locationAccuracy: null, user: { name: "Off", documents: [] } },
  ];
  vendors = [
    { id: "v-live-unverified", approvalStatus: "APPROVED", proposalOnly: false, pickupVerified: false },
    { id: "v-live-verified", approvalStatus: "APPROVED", proposalOnly: false, pickupVerified: true },
    { id: "v-proposal", approvalStatus: "APPROVED", proposalOnly: true, pickupVerified: false },
    { id: "v-applicant", approvalStatus: "SUBMITTED", proposalOnly: false, pickupVerified: false },
  ];
  heartbeats = [];
}
reset();

const byOrder = (rows: Row[], orderBy?: Row) => {
  if (!orderBy) return rows;
  const [[key, dir]] = Object.entries(orderBy);
  return [...rows].sort((a, b) => {
    if (typeof a[key] === "string" && typeof b[key] === "string") {
      return dir === "asc" ? String(a[key]).localeCompare(String(b[key])) : String(b[key]).localeCompare(String(a[key]));
    }
    const x = (a[key] as Date | null)?.getTime?.() ?? 0;
    const y = (b[key] as Date | null)?.getTime?.() ?? 0;
    return dir === "asc" ? x - y : y - x;
  });
};

Object.assign(globalThis, {
  prisma: {
    $transaction: async (work: (tx: unknown) => Promise<unknown>, options: { isolationLevel: string }) => {
      assert.equal(options.isolationLevel, "RepeatableRead");
      return work((globalThis as unknown as { prisma: unknown }).prisma);
    },
    booking: {
      findMany: async ({ where, orderBy, take }: { where?: Row; orderBy?: Row; take?: number }) =>
        byOrder(bookings.filter((b) => matches(b, where)), orderBy).slice(0, take ?? 1000),
      count: async ({ where }: { where?: Row }) => bookings.filter((b) => matches(b, where)).length,
    },
    driver: {
      findMany: async ({ where, orderBy, take }: { where?: Row; orderBy?: Row; take?: number }) => byOrder(drivers.filter((d) => matches(d, where)), orderBy).slice(0, take ?? 1000),
    },
    vendor: { count: async ({ where }: { where?: Row }) => vendors.filter((v) => matches(v, where)).length },
    bookingEvent: { findMany: async () => [] },
    dispatchOffer: { findMany: async () => [] },
    opsHeartbeat: {
      findMany: async ({ where }: { where?: Row }) => heartbeats.filter((h) => matches(h, where)),
    },
    paymentEvent: { findFirst: async () => null },
    pushDevice: { count: async () => 0 },
    notificationDelivery: { count: async () => 0, findFirst: async () => null },
  },
});

const route = await import("../app/api/admin/operations/route");
const report = async () => {
  const res = await route.GET(new Request("https://nowww.invalid/api/admin/operations"));
  assert.equal(res.status, 200);
  return res.json();
};

test("the fleet lists approved Generals on shift, with GPS freshness by dispatch's own rule", async () => {
  reset();
  const r = await report();
  const ids = r.fleet.drivers.map((d: Row) => d.id).sort();
  assert.deepEqual(ids, ["g-fresh", "g-stale"], "an unapproved or offline account was listed as on shift");
  const fresh = r.fleet.drivers.find((d: Row) => d.id === "g-fresh");
  assert.equal(fresh.name, "Sipho");
  assert.equal(fresh.plate, "ND1");
  assert.equal(fresh.gpsFresh, true);
  const stale = r.fleet.drivers.find((d: Row) => d.id === "g-stale");
  // NOWWW_LOCATION_FRESHNESS_SECONDS=30 here, so a 45-second fix is stale.
  assert.equal(stale.gpsFresh, false);
  assert.ok(stale.gpsAgeSeconds >= 45);
  assert.equal(r.fleet.freshGps, 1);
  assert.equal(r.fleet.online, 1);
  assert.equal(r.fleet.busy, 1);
  assert.equal(r.config.locationFreshnessSeconds, 30);
});

test("paid orders a store is preparing are listed with how long they have waited", async () => {
  reset();
  const r = await report();
  assert.deepEqual(r.preparing.map((b: Row) => b.id), ["preparing-1"]);
  assert.equal(r.preparing[0].merchant, "Umkomaas Spar");
  assert.equal(r.preparing[0].customer, "Thandi");
  assert.ok(r.preparing[0].waitingSeconds >= 420);
  assert.equal(r.attention.preparing, 1);
});

test("paid collection orders that are ready are listed, and are not flagged as missing a General", async () => {
  reset();
  const r = await report();
  assert.deepEqual(r.readyToCollect.map((b: Row) => b.id), ["collect-1"]);
  assert.ok(r.readyToCollect[0].waitingSeconds >= 900);
  const active = r.active.find((b: Row) => b.id === "collect-1");
  assert.ok(active, "the ready collection order is still an active order");
  assert.deepEqual(active.flags, [], "a collection order never has a General; that is not a fault");
});

test("payment pending lists open orders unpaid for more than 15 minutes, with their age", async () => {
  reset();
  const r = await report();
  const ids = r.paymentPending.items.map((b: Row) => b.id);
  assert.deepEqual(ids, ["unpaid-old", "failed-old"], "newest first; recent, paid and cancelled orders left out");
  assert.equal(r.paymentPending.total, 2);
  assert.equal(r.paymentPending.olderThanSeconds, 900);
  assert.ok(r.paymentPending.items[0].ageSeconds >= 20 * 60);
  assert.equal(r.paymentPending.items[1].paymentStatus, "FAILED");
  assert.equal(r.attention.paymentPending, 2);
});

test("orders waiting for a General name their store", async () => {
  reset();
  const r = await report();
  assert.deepEqual(r.awaitingDispatch.map((b: Row) => b.id), ["dispatch-1"]);
  assert.equal(r.awaitingDispatch[0].merchant, "Umkomaas Spar");
});

test("live stores with an unconfirmed pickup are counted; proposals and applicants are not", async () => {
  reset();
  const r = await report();
  assert.equal(r.attention.unconfirmedPickupStores, 1);
});

test("system health says the sweep never ran, and clears once it has", async () => {
  reset();
  let r = await report();
  assert.equal(r.health.sweep.lastRanAt, null);
  assert.equal(r.health.sweep.stalled, true);
  assert.equal(r.health.sweep.configured, false);
  assert.equal(r.health.webhook.provider, "stripe");
  assert.equal(r.health.webhook.lastAt, null);
  assert.equal(r.health.push.workerStalled, false);

  heartbeats = [{ name: "recovery", ranAt: ago(5 * 60) }];
  r = await report();
  assert.equal(r.health.sweep.stalled, false);
  assert.equal(r.health.sweep.minutesAgo, 5);
});

test("nothing on the summary carries a customer's phone or address beyond the existing trip card", async () => {
  reset();
  const r = await report();
  const summary = JSON.stringify({ p: r.preparing, c: r.readyToCollect, u: r.paymentPending, f: r.fleet });
  assert.doesNotMatch(summary, /\+27|phone|Home/);
});

 test("expiry counts include offline approved drivers and keep missing expiry data explicit", async () => {
  reset();
  const r = await report();
  assert.equal(r.documentExpiry.totalApproved, 3);
  assert.equal(r.documentExpiry.totalAttention, 3);
  assert.deepEqual(r.documentExpiry.counts, { current: 0, expiring: 0, expired: 0, rejected: 0, unknown: 3 });
  assert.deepEqual(r.documentExpiry.items.map((d: Row) => d.id), ["g-fresh", "g-offline", "g-stale"]);
  const off = r.documentExpiry.items.find((d: Row) => d.id === "g-offline");
  assert.equal(off.status, "OFFLINE");
  assert.deepEqual(off.missingKinds, ["license", "registration"]);
  assert.equal(off.canReceiveNewJobs, true, "Legacy expiry gate stays explicitly unverified, rather than inventing a review");
  assert.equal(off.href, "/admin/approvals?driverId=g-offline#driver-g-offline");
  assert.doesNotMatch(JSON.stringify(r.documentExpiry), /storagePath|reviewedBy|phone|email/);
  assert.equal(r.documentExpiry.truncated, false);
});
