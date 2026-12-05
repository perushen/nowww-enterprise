import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database. The mandate for these numbers is that they come from
// real records and that a rate is never invented. These tests are mostly about
// the second half: what the endpoint says when it does not know.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const users: Record<string, Row> = {
  operator: { id: "operator", email: "ops@test.invalid", name: "Operator", phone: "+27821111111", role: "ADMIN" },
  customer: { id: "customer", email: "c@test.invalid", name: "Customer", phone: "+27821111112", role: "USER" },
};

let bookings: Row[];
let ledger: Row[];
let events: Row[];
let offers: Row[];
let cases: Row[];

function reset() {
  bookings = [];
  ledger = [];
  events = [];
  offers = [];
  cases = [];
}
reset();

function order(overrides: Row = {}): Row {
  return {
    id: `b${bookings.length + 1}`, type: "GROCERY", status: "COMPLETED",
    paymentStatus: "PAID", fulfillment: "delivery", vendorId: "store",
    merchantStatus: "READY", driverId: "general", createdAt: new Date(),
    ...overrides,
  };
}

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) => users[String(where.id ?? "")] ?? null,
      groupBy: async () => [{ role: "USER", _count: { role: 3 } }],
    },
    vendor: { groupBy: async () => [{ approvalStatus: "APPROVED", _count: { approvalStatus: 1 } }] },
    driver: {
      groupBy: async () => [{ approvalStatus: "APPROVED", _count: { approvalStatus: 2 } }],
      count: async () => 1,
    },
    booking: { findMany: async ({ where }: { where: Row }) => {
      // Model nullable SQL filtering: NOT proposal alone loses null rows.
      if (where.paymentProvider) return structuredClone(bookings.filter(b => b.paymentProvider != null && b.paymentProvider !== "proposal"));
      return structuredClone(bookings.filter(b => b.paymentProvider !== "proposal"));
    } },
    ledgerEntry: { groupBy: async () => structuredClone(ledger) },
    supportCase: { groupBy: async () => structuredClone(cases) },
    bookingEvent: { findMany: async () => structuredClone(events) },
    dispatchOffer: { groupBy: async () => structuredClone(offers) },
  },
});

const analytics = await import("../app/api/admin/analytics/route");

const req = (actor?: string) =>
  new Request("https://nowww.invalid/api/admin/analytics", {
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
  });

const read = async () => (await analytics.GET(req("operator"))).json();

test("analytics is operator-only", async () => {
  reset();
  assert.equal((await analytics.GET(req())).status, 401);
  assert.equal((await analytics.GET(req("customer"))).status, 401);
  assert.equal((await analytics.GET(req("operator"))).status, 200);
});

test("with no data, every rate is null with a reason rather than zero", async () => {
  reset();
  const report = await read();
  for (const [name, r] of Object.entries(report.funnel) as Array<[string, Row]>) {
    if (typeof r !== "object" || r === null) continue;
    assert.equal(r.value, null, `${name} should not be a number yet`);
    assert.ok(r.note, `${name} should say why it is unknown`);
  }
});

test("a rate over a handful of orders is refused, not reported", async () => {
  reset();
  // Three of four paid. 75% would be a headline; four orders is not a rate.
  bookings = [order(), order(), order(), order({ paymentStatus: "UNPAID" })];
  const report = await read();
  assert.equal(report.funnel.paymentConversion.value, null);
  assert.match(report.funnel.paymentConversion.note, /too few/);
  assert.equal(report.funnel.paymentConversion.denominator, 4, "the counts are still reported");
});

test("once there is a real sample the rate is reported", async () => {
  reset();
  bookings = [order(), order(), order(), order(), order(), order({ paymentStatus: "UNPAID" })];
  const report = await read();
  assert.equal(report.funnel.paymentConversion.denominator, 6);
  assert.equal(report.funnel.paymentConversion.numerator, 5);
  assert.equal(report.funnel.paymentConversion.value, 83.3);
});

test("completion is measured separately for deliveries and rides", async () => {
  reset();
  bookings = [
    ...Array.from({ length: 5 }, () => order()),
    ...Array.from({ length: 5 }, () => order({ type: "RIDE", status: "CANCELLED" })),
  ];
  const report = await read();
  assert.equal(report.funnel.deliveryCompletion.value, 100);
  assert.equal(report.funnel.rideCompletion.value, 0, "a real zero is reported, unlike an unknown");
});

test("dispatch time is measured from the events, and only where both exist", async () => {
  reset();
  const base = Date.now();
  events = [
    { bookingId: "b1", event: "DISPATCH_OPENED", createdAt: new Date(base) },
    { bookingId: "b1", event: "DRIVER_ASSIGNED", createdAt: new Date(base + 30_000) },
    { bookingId: "b2", event: "DISPATCH_OPENED", createdAt: new Date(base) },
    { bookingId: "b2", event: "DRIVER_ASSIGNED", createdAt: new Date(base + 90_000) },
    // Opened and never taken: counted as a failure, not as a fast assignment.
    { bookingId: "b3", event: "DISPATCH_OPENED", createdAt: new Date(base) },
  ];
  const report = await read();
  assert.equal(report.dispatch.openedCount, 3);
  assert.equal(report.dispatch.assignedCount, 2);
  assert.equal(report.dispatch.measuredFrom, 2);
  assert.equal(report.dispatch.medianSecondsToAssign, 60);
  assert.equal(report.funnel.dispatchSuccess.value, null, "three is too few to be a rate");
  assert.equal(report.funnel.dispatchSuccess.numerator, 2);
});

test("median dispatch time is null when nothing has been dispatched", async () => {
  reset();
  events = [{ bookingId: "b1", event: "DISPATCH_OPENED", createdAt: new Date() }];
  const report = await read();
  assert.equal(report.dispatch.medianSecondsToAssign, null);
  assert.equal(report.dispatch.measuredFrom, 0);
});

test("money comes from the ledger, as positive amounts", async () => {
  reset();
  ledger = [
    { entryType: "CHARGE", _sum: { amountCents: 12999 } },
    { entryType: "MERCHANDISE", _sum: { amountCents: -10000 } },
    { entryType: "DRIVER_EARNING", _sum: { amountCents: -2399 } },
    { entryType: "PLATFORM_FEE", _sum: { amountCents: -600 } },
  ];
  const report = await read();
  assert.equal(report.money.grossCents, 12999);
  assert.equal(report.money.merchandiseCents, 10000);
  assert.equal(report.money.driverEarningsCents, 2399);
  assert.equal(report.money.platformRevenueCents, 600);
  assert.equal(report.money.note, undefined);
});

test("an empty ledger says so rather than reporting zero revenue", async () => {
  reset();
  bookings = [order(), order()];
  const report = await read();
  assert.equal(report.money.grossCents, 0);
  assert.match(report.money.note, /No ledger entries/);
});

test("support volume is broken out by severity", async () => {
  reset();
  cases = [
    { severity: "CRITICAL", _count: { severity: 1 } },
    { severity: "NORMAL", _count: { severity: 4 } },
  ];
  const report = await read();
  assert.equal(report.support.total, 5);
  assert.equal(report.support.bySeverity.CRITICAL, 1);
});

test("the reporting window is stated, not assumed", async () => {
  reset();
  const report = await read();
  assert.ok(report.window.since);
  assert.equal(report.window.days, 30);
  assert.ok(report.checkedAt);
});


test("unpaid requests with no payment provider remain in the conversion denominator", async () => {
  reset();
  bookings = [order({ paymentProvider: null, paymentStatus: "UNPAID" }), order({ paymentProvider: "paystack" }), order({ paymentProvider: "proposal" })];
  const report = await read();
  assert.equal(report.funnel.orderRequests, 2);
  assert.equal(report.funnel.paymentConversion.denominator, 2);
  assert.equal(report.funnel.paymentConversion.numerator, 1);
});

test("merchant acceptance counts only the paid cohort", async () => {
  reset();
  bookings = [...Array.from({length: 5}, () => order()), order({paymentStatus: "UNPAID"})];
  const report = await read();
  assert.equal(report.funnel.merchantAcceptance.value, 100);
  assert.equal(report.funnel.merchantAcceptance.numerator, 5);
});

test("assignments from requests outside the dispatch window cannot inflate success", async () => {
  reset();
  events = [{bookingId: "old", event: "DRIVER_ASSIGNED", createdAt: new Date()}];
  const report = await read();
  assert.equal(report.dispatch.assignedCount, 0);
  assert.equal(report.dispatch.openedCount, 0);
});
