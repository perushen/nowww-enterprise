import assert from "node:assert/strict";
import test from "node:test";
import { syntheticLivePayment } from "./support/verified-live-payment";

/**
 * Isolated: no database. What this suite is for is the arithmetic, because this is
 * money: that a lot expiring removes only what is left of it, that a refund takes
 * back only what is still there and records the rest instead of inventing a debt,
 * that the same credit cannot be promised to two orders, and that a referral pays
 * after the order rather than after the signup.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  ADMIN_REQUIRE_AUTH: "true",
  NOWWW_REWARDS_ENABLED: "true",
  NOWWW_REWARD_CASHBACK_RATE: "0.05",
  NOWWW_REWARD_CASHBACK_MAX_CENTS: "2000",
  NOWWW_REWARD_WELCOME_CENTS: "1000",
  NOWWW_REWARD_MISSION_CENTS: "500",
  NOWWW_REWARD_REFERRER_CENTS: "2500",
  NOWWW_REWARD_REFEREE_CENTS: "2500",
  NOWWW_REFERRAL_HOLD_DAYS: "7",
  NOWWW_REFERRALS_PER_WINDOW: "2",
  NOWWW_REWARD_EXPIRY_DAYS: "90",
  NOWWW_REWARDS_MAX_REDEEM_PERCENT: "50",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;

const { resetRateLimits } = await import("../lib/rate-limit");

const users: Record<string, Row> = {
  customer: { id: "customer", email: "cust@test.invalid", name: "Thandi", phone: "+27821111111", role: "USER", referralCode: null },
  friend: { id: "friend", email: "friend@test.invalid", name: "Ayanda", phone: "+27821111112", role: "USER", referralCode: null },
  other: { id: "other", email: "other@test.invalid", name: "Sipho", phone: "+27821111113", role: "USER", referralCode: null },
  operator: { id: "operator", email: "ops@test.invalid", name: "Operator", phone: "+27821111114", role: "ADMIN", referralCode: null },
};

let entries: Row[];
let auditEvents: Row[];
let referrals: Row[];
let bookings: Row[];
let devices: Row[];
let seq: number;

function reset() {
  resetRateLimits();
  entries = [];
  auditEvents = [];
  referrals = [];
  devices = [];
  seq = 0;
  for (const user of Object.values(users)) user.referralCode = null;
  bookings = [{
    id: "order", userId: "customer", status: "COMPLETED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery", total: 200, totalCents: 20_000,
    creditAppliedCents: 0, stripeSessionId: null, paymentProvider: null,
    vendorId: "store", vendor: { businessName: "Umhlanga Fresh", proposalOnly: false },
    createdAt: new Date(),
  }];
}
reset();

function markFixtureLive(bookingId:string){
  const booking=bookings.find(row=>row.id===bookingId)!;
  assert.ok(booking&&booking.paymentStatus==="PAID");
  Object.assign(booking,syntheticLivePayment(bookingId,Number(booking.totalCents),String(booking.status)));
}
function markFixtureRefunded(bookingId:string){
 markFixtureLive(bookingId);const booking=bookings.find(row=>row.id===bookingId)!;
 booking.paymentStatus="REFUNDED";
 (booking.paymentEvents as Row[]).push({bookingId,provider:"stripe",providerEventId:`evt_refund_${bookingId}`,type:"charge.refunded",
   status:"PROCESSED",paymentIntentId:booking.stripePaymentIntentId,amountCents:booking.totalCents,currency:"zar",detail:"Verified full live refund."});
}
const id = (prefix: string) => `${prefix}${(seq += 1)}`;

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR") return (value as Row[]).some((clause) => matches(row, clause));
    if (key === "AND") return (value as Row[]).every((clause) => matches(row, clause));
    if (key === "NOT") return !matches(row, value as Row);
    if (value === null) return row[key] === null || row[key] === undefined;
    if (value instanceof Date) return (row[key] as Date)?.getTime?.() === value.getTime();
    if (value && typeof value === "object") {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      if ("notIn" in op) return !(op.notIn as unknown[]).includes(row[key]);
      if ("not" in op) return op.not === null ? row[key] !== null : row[key] !== op.not;
      const actual = row[key];
      if ("gt" in op) return typeof actual === "number" ? actual > (op.gt as number) : Boolean(actual) && (actual as Date).getTime() > (op.gt as Date).getTime();
      if ("lt" in op) return typeof actual === "number" ? actual < (op.lt as number) : Boolean(actual) && (actual as Date).getTime() < (op.lt as Date).getTime();
      if ("gte" in op) return typeof actual === "number" ? actual >= (op.gte as number) : Boolean(actual) && (actual as Date).getTime() >= (op.gte as Date).getTime();
      if ("lte" in op) return typeof actual === "number" ? actual <= (op.lte as number) : Boolean(actual) && (actual as Date).getTime() <= (op.lte as Date).getTime();
      return true;
    }
    return row[key] === value;
  });
}

function createEntry(data: Row): Row {
  // The unique reference is the idempotency guarantee in production, so the fake
  // enforces it rather than quietly writing a second grant.
  if (entries.some((e) => e.reference === data.reference)) {
    throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
  }
  const row: Row = {
    id: id("re"), status: "POSTED", currency: "zar", lotId: null, ruleId: null,
    expiresAt: null, fundedBy: "PLATFORM", vendorId: null, bookingId: null,
    referralId: null, detail: null, createdAt: new Date(), updatedAt: new Date(), ...data,
  };
  entries.push(row);
  return row;
}

const rewardEntryApi = {
  create: async ({ data }: { data: Row }) => createEntry(data),
  createManyAndReturn:async({data}:{data:Row|Row[]})=>{const rows:Array<Row>=[];for(const item of Array.isArray(data)?data:[data]){try{rows.push(createEntry(item))}catch{/* skipDuplicates */}}return rows;},
  createMany: async ({ data }: { data: Row[] }) => {
    let count = 0;
    for (const row of data) {
      try { createEntry(row); count++; } catch { /* skipDuplicates */ }
    }
    return { count };
  },
  findMany: async ({ where, orderBy, take }: { where: Row; orderBy?: Row | Row[]; take?: number }) => {
    let rows = entries.filter((e) => matches(e, where));
    const first = Array.isArray(orderBy) ? orderBy[0] : orderBy;
    if (first && "expiresAt" in first) {
      // Nulls last, which is what "soonest expiry first" has to mean.
      rows = rows.slice().sort((a, b) => {
        const left = (a.expiresAt as Date | null)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const right = (b.expiresAt as Date | null)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return left - right;
      });
    }
    return take ? rows.slice(0, take) : rows;
  },
  findUnique: async ({ where }: { where: Row }) => entries.find((e) => e.id === where.id) ?? null,
  update: async ({ where, data }: { where: Row; data: Row }) => {
    const row = entries.find((e) => e.id === where.id)!;
    Object.assign(row, data);
    return row;
  },
  updateMany: async ({ where, data }: { where: Row; data: Row }) => {
    const hit = entries.filter((e) => matches(e, where));
    hit.forEach((e) => Object.assign(e, data));
    return { count: hit.length };
  },
  aggregate: async ({ where }: { where?: Row }) => {
    const rows = entries.filter((e) => !where || matches(e, where));
    return {
      _sum: { amountCents: rows.reduce((sum, e) => sum + (e.amountCents as number), 0) },
      _count: rows.length,
    };
  },
};

Object.assign(globalThis, {
  prisma: {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn((globalThis as unknown as { prisma: Row }).prisma),
    user: {
      findUnique: async ({ where }: { where: Row }) => {
        if (where.id) return users[String(where.id)] ?? null;
        if (where.referralCode) {
          return Object.values(users).find((u) => u.referralCode === where.referralCode) ?? null;
        }
        return null;
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = users[String(where.id)];
        if (data.referralCode && Object.values(users).some((u) => u.referralCode === data.referralCode)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        Object.assign(row, data);
        return row;
      },
    },
    booking: {
      findUnique: async ({ where }: { where: Row }) => {
        const row = bookings.find((b) => b.id === where.id);
        return row ? structuredClone(row) : null;
      },
      count: async ({ where }: { where: Row }) => bookings.filter((b) => matches(b, where)).length,
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = bookings.filter((b) => matches(b, where));
        hit.forEach((b) => Object.assign(b, data));
        return { count: hit.length };
      },
      findMany: async ({ where, distinct, take }: { where: Row; distinct?: string[];take?:number }) => {
        const rows = bookings.filter((b) => matches(b, where)).slice(0,take??bookings.length);
        if (!distinct?.length) return rows;
        const seen = new Set<unknown>();
        return rows.filter((row) => {
          const key = row[distinct[0]];
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      },
    },
    rewardEntry: rewardEntryApi,
    referral: {
      create: async ({ data }: { data: Row }) => {
        if (referrals.some((r) => r.refereeId === data.refereeId)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row: Row = {
          id: id("ref"), status: "PENDING", heldForReview: false, riskFlags: null,
          qualifiedBookingId: null, qualifiedAt: null, rewardedAt: null,
          rejectedReason: null, createdAt: new Date(), updatedAt: new Date(), ...data,
        };
        referrals.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: Row }) =>
        referrals.find((r) => (where.id ? r.id === where.id : r.refereeId === where.refereeId)) ?? null,
      findMany: async ({ where, take }: { where: Row; take?: number }) => {
        const rows = referrals.filter((r) => matches(r, where));
        return take ? rows.slice(0, take) : rows;
      },
      count: async ({ where }: { where: Row }) => referrals.filter((r) => matches(r, where)).length,
      updateMany: async ({where,data}:{where:Row;data:Row})=>{const hit=referrals.filter(r=>matches(r,where));hit.forEach(r=>Object.assign(r,data));return {count:hit.length};},
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = referrals.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    pushDevice: {
      findFirst: async ({ where }: { where: Row }) => devices.find((d) => matches(d, where)) ?? null,
    },
    bookingEvent: { create: async ({ data }: { data: Row }) => { auditEvents.push(data); return data; } },
    ledgerEntry: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
    notification: { create: async () => ({ id: "n" }), createMany: async () => ({ count: 0 }) },
  },
});

const ledger = await import("../lib/rewards/ledger");
const referralsLib = await import("../lib/rewards/referrals");
const earn = await import("../lib/rewards/earn");
const config = await import("../lib/rewards/config");
const rewardsRoute = await import("../app/api/rewards/route");
const referralRoute = await import("../app/api/rewards/referral/route");
const adminRoute = await import("../app/api/admin/rewards/route");
const redeemRoute = await import("../app/api/rewards/redeem/route");
const redemption = await import("../lib/rewards/redemption");

const req = (actor: string | undefined, body?: Row, method = body ? "POST" : "GET") =>
  new Request("https://nowww.invalid/api/rewards", {
    method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const grant = (amountCents: number, reference: string, extra: Row = {}) =>
  ledger.grantReward({
    userId: "customer", amountCents, kind: "OPERATOR_GRANT",
    reason: "Test credit", reference, authorization:{source:"OPERATOR_AUTHORIZED",actor:"operator@test.invalid"}, ...extra,
  });

// --------------------------------------------------------------- the arithmetic

test("a balance is the sum of its lots, and each lot shows where it came from", async () => {
  reset();
  await grant(1000, "a");
  await grant(500, "b");

  const balance = await ledger.rewardBalance("customer");
  assert.equal(balance.availableCents, 1500);
  assert.equal(balance.lots.length, 2);
  assert.equal(balance.lots.every((lot) => lot.reason === "Test credit"), true);
  assert.equal(balance.lots.every((lot) => lot.expiresAt !== null), true, "every reward shows its date");
});

test("granting twice for the same cause grants once", async () => {
  reset();
  assert.ok(await grant(1000, "same"));
  assert.equal(await grant(1000, "same"), null, "the reference is the guarantee");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 1000);
});

test("spending draws down the lot closest to expiring", async () => {
  reset();
  await grant(1000, "later", { expiresAt: new Date(Date.now() + 60 * 86_400_000) });
  await grant(1000, "sooner", { expiresAt: new Date(Date.now() + 2 * 86_400_000) });

  const reserved = await ledger.reserveCredit({
    userId: "customer", bookingId: "order", requestedCents: 800, orderTotalCents: 20_000,
  });
  assert.equal(reserved.ok, true);
  if (!reserved.ok) return;

  // The credit that was about to die is the credit that got used, which is the
  // version that favours the customer.
  const sooner = entries.find((e) => e.reference === "sooner")!;
  assert.equal(reserved.reservation.lots[0].lotId, sooner.id);
  assert.equal(reserved.reservation.amountCents, 800);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 1200);
});

test("a lot that expires takes only what is left of it", async () => {
  reset();
  const lot = await grant(1000, "expiring", { expiresAt: new Date(Date.now() + 86_400_000) });
  assert.ok(lot);
  await ledger.reserveCredit({ userId: "customer", bookingId: "order", requestedCents: 600, orderTotalCents: 20_000 });
  await ledger.commitReservation("order");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 400);

  // Time passes. The 600 was already spent, so expiry removes 400 and not 1000 —
  // which is the whole reason a lot's remainder is derived rather than stored.
  (entries.find((e) => e.reference === "expiring") as Row).expiresAt = new Date(Date.now() - 1000);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
  assert.equal(await ledger.expireLots(), 1);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
});

test("credit already committed to an order cannot be promised to another", async () => {
  reset();
  await grant(1000, "only");
  const first = await ledger.reserveCredit({
    userId: "customer", bookingId: "order", requestedCents: 1000, orderTotalCents: 20_000,
  });
  assert.equal(first.ok, true);

  const second = await ledger.reserveCredit({
    userId: "customer", bookingId: "order-two", requestedCents: 1000, orderTotalCents: 20_000,
  });
  assert.equal(second.ok, false);
  if (second.ok) return;
  assert.match(second.reason, /Not enough credit/);
  assert.equal(second.availableCents, 0);
});

test("credit can only cover part of an order", async () => {
  reset();
  await grant(20_000, "plenty");
  const attempt = await ledger.reserveCredit({
    userId: "customer", bookingId: "order", requestedCents: 20_000, orderTotalCents: 10_000,
  });
  assert.equal(attempt.ok, true);
  if (!attempt.ok) return;
  // Half of a R100 order, because the rest has to be paid.
  assert.equal(attempt.reservation.amountCents, 5000);
  assert.equal(ledger.redeemableCeiling(10_000), 5000);
});

test("an unpaid order gives its credit back", async () => {
  reset();
  await grant(1000, "lot");
  await ledger.reserveCredit({ userId: "customer", bookingId: "order", requestedCents: 1000, orderTotalCents: 20_000 });
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);

  assert.equal(await ledger.releaseReservation("order"), 1);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 1000);
});

test("a refund returns spent credit to its own lot, keeping the date it had", async () => {
  reset();
  const expiry = new Date(Date.now() + 30 * 86_400_000);
  await grant(1000, "lot", { expiresAt: expiry });
  await ledger.reserveCredit({ userId: "customer", bookingId: "order", requestedCents: 1000, orderTotalCents: 20_000 });
  await ledger.commitReservation("order");

  markFixtureRefunded("order");
  assert.equal(await ledger.refundRedeemedCredit("order"), 1000);
  const balance = await ledger.rewardBalance("customer");
  assert.equal(balance.availableCents, 1000);
  assert.equal(balance.lots.length, 1);
  assert.equal((balance.lots[0].expiresAt as Date).getTime(), expiry.getTime(), "the promised date survives");

  // Running the refund twice does not pay twice.
  assert.equal(await ledger.refundRedeemedCredit("order"), 0);
});

test("a refund after the original reward expired grants fresh credit and says why", async () => {
  reset();
  await grant(1000, "lot", { expiresAt: new Date(Date.now() + 86_400_000) });
  await ledger.reserveCredit({ userId: "customer", bookingId: "order", requestedCents: 1000, orderTotalCents: 20_000 });
  await ledger.commitReservation("order");
  (entries.find((e) => e.reference === "lot") as Row).expiresAt = new Date(Date.now() - 1000);
  await ledger.expireLots();

  markFixtureRefunded("order");
  assert.equal(await ledger.refundRedeemedCredit("order"), 1000);
  const balance = await ledger.rewardBalance("customer");
  assert.equal(balance.availableCents, 1000, "a platform refund must not cost the customer their credit");
  const fresh = entries.find((e) => e.kind === "SERVICE_RECOVERY")!;
  assert.match(String(fresh.reason), /had expired, so this is a new one/);
});

test("a refunded order's cashback is taken back", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  // 5% of R200, plus the welcome credit and the missions this order completed.
  const cashback = entries.find((e) => e.kind === "ORDER_CASHBACK")!;
  assert.equal(cashback.amountCents, 1000);

  const result = await ledger.clawbackEarnedCredit("order");
  assert.equal(result.clawedBackCents > 0, true);
  assert.equal(result.shortfallCents, 0);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
});

test("cashback already spent is not chased into a debt, and the shortfall is recorded", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  const before = (await ledger.rewardBalance("customer")).availableCents;
  assert.ok(before > 0);

  // Spend all of it on another order, then refund the one that earned it.
  await ledger.reserveCredit({
    userId: "customer", bookingId: "other-order", requestedCents: before, orderTotalCents: before * 4,
  });
  await ledger.commitReservation("other-order");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);

  const result = await ledger.clawbackEarnedCredit("order");
  assert.equal(result.clawedBackCents, 0);
  assert.ok(result.shortfallCents > 0, "the platform's loss is recorded, not billed to the customer");
  const balance = await ledger.rewardBalance("customer");
  assert.equal(balance.availableCents, 0, "and never negative");
});

// ------------------------------------------------------------------- earning

test("nothing is earned until an order is genuinely completed and paid", async () => {
  reset();
  bookings[0].status = "ASSIGNED";
  assert.equal((await earn.earnOnCompletion("order")).cashbackCents, 0);

  bookings[0].status = "COMPLETED";
  bookings[0].paymentStatus = "UNPAID";
  assert.equal((await earn.earnOnCompletion("order")).cashbackCents, 0);
  assert.equal(entries.length, 0);
});

test("cashback is capped per order so one large order is not a windfall", async () => {
  reset();
  bookings[0].totalCents = 200_000;
  markFixtureLive("order");const result = await earn.earnOnCompletion("order");
  assert.equal(result.cashbackCents, 2000, "5% of R2000 would be R100; the cap is R20");
});

test("earning the same order twice earns once", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  const after = (await ledger.rewardBalance("customer")).availableCents;
  markFixtureLive("order");await earn.earnOnCompletion("order");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, after);
});

test("welcome credit is once per account, not once per order that looks like a first", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  assert.equal(entries.filter((e) => e.kind === "WELCOME").length, 1);

  bookings.push({ ...structuredClone(bookings[0]), id: "order-2" });
  markFixtureLive("order-2");await earn.earnOnCompletion("order-2");
  assert.equal(entries.filter((e) => e.kind === "WELCOME").length, 1);
});

test("a tier is counted in orders and states the window it was measured over", async () => {
  reset();
  markFixtureLive("order");
  const snapshot = await earn.tierSnapshot("customer");
  assert.equal(snapshot.windowDays, config.TIER_WINDOW_DAYS);
  assert.equal(snapshot.ordersInWindow, 1);
  assert.equal(snapshot.tier, "bronze");
  assert.ok(snapshot.nextTier);

  // Spending more per order cannot climb the ladder faster: only the count moves it.
  bookings[0].totalCents = 10_000_000; markFixtureLive("order");
  assert.equal((await earn.tierSnapshot("customer")).tier, "bronze");

  for (let i = 0; i < 3; i++) {
    bookings.push({ ...structuredClone(bookings[0]), id: `extra-${i}` });markFixtureLive(`extra-${i}`);
  }
  assert.equal((await earn.tierSnapshot("customer")).tier, "silver");
});

test("no mission can be completed by spending more", async () => {
  // A guard on the rules themselves rather than on one run of them: a mission
  // whose qualifier is a rand amount would fail this.
  for (const mission of config.MISSIONS) {
    assert.ok(["ANY", "COLLECTION", "RIDE", "DISTINCT_SERVICES"].includes(mission.qualifier));
    assert.equal(/spend|R\d/i.test(mission.terms), false, `${mission.id} mentions spending`);
  }
});

// ------------------------------------------------------------------ referrals

test("a referral pays after the friend's first order, not after their signup", async () => {
  reset();
  const code = await referralsLib.referralCodeFor("customer");
  assert.ok(code);

  const claimed = await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  assert.equal(claimed.ok, true);
  assert.equal(entries.length, 0, "a signup earns nothing");

  // The friend's first order completes. Both sides are now promised credit, and
  // both are held: a refund has to be able to land first.
  bookings.push({
    id: "friend-order", userId: "friend", status: "COMPLETED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery", total: 100, totalCents: 10_000,
    vendorId: null, vendor: null, createdAt: new Date(),
  });
  markFixtureLive("friend-order");await earn.earnOnCompletion("friend-order");

  const held = entries.filter((e) => e.status === "PENDING");
  assert.equal(held.length, 2);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
  assert.equal((await ledger.rewardBalance("customer")).pendingCents, 2500);
  assert.match(String(held[0].reason), /Available from/, "the customer is told when");

  // The hold runs out and the qualifying order is still good.
  const released = await referralsLib.releaseMaturedReferrals(new Date(Date.now()+8*86_400_000));
  assert.deepEqual(released, { released: 1, rejected: 0 });
  assert.equal((await ledger.rewardBalance("customer",new Date(Date.now()+8*86_400_000))).availableCents, 2500);
  assert.equal(referrals[0].status, "REWARDED");
});

test("a referral whose qualifying order was refunded pays nobody", async () => {
  reset();
  const code = await referralsLib.referralCodeFor("customer");
  await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  bookings.push({
    id: "friend-order", userId: "friend", status: "COMPLETED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery", total: 100, totalCents: 10_000,
    vendorId: null, vendor: null, createdAt: new Date(),
  });
  markFixtureLive("friend-order");await earn.earnOnCompletion("friend-order");

  // Refunded during the hold. This is what the hold is for.
  const order = bookings.find((b) => b.id === "friend-order")!;
  order.paymentStatus = "REFUNDED";
  (order.paymentEvents as Row[]).push({bookingId:order.id,provider:"stripe",providerEventId:"evt_refund",type:"charge.refunded",status:"PROCESSED",paymentIntentId:order.stripePaymentIntentId,amountCents:10000,currency:"zar",detail:"Verified full live refund."});

  assert.deepEqual(await referralsLib.releaseMaturedReferrals(new Date(Date.now()+8*86_400_000)), { released: 0, rejected: 1 });
  assert.equal(referrals[0].status, "REJECTED");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
  assert.equal((await ledger.rewardBalance("customer")).pendingCents, 0);
});

test("you cannot refer yourself, and you can only be referred once", async () => {
  reset();
  const code = await referralsLib.referralCodeFor("customer");
  const self = await referralsLib.claimReferral({ refereeId: "customer", code: code! });
  assert.equal(self.ok, false);
  if (!self.ok) assert.match(self.reason, /cannot refer yourself/);

  await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  const otherCode = await referralsLib.referralCodeFor("other");
  const again = await referralsLib.claimReferral({ refereeId: "friend", code: otherCode! });
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.status, 409);
  assert.equal(referrals.length, 1);
});

test("an unknown code is refused the same way an invalid one is", async () => {
  reset();
  const unknown = await referralsLib.claimReferral({ refereeId: "friend", code: "NWZZZZZZ" });
  const invalid = await referralsLib.claimReferral({ refereeId: "friend", code: "hello" });
  assert.equal(unknown.ok, false);
  assert.equal(invalid.ok, false);
  if (!unknown.ok && !invalid.ok) {
    assert.equal(unknown.reason, invalid.reason, "so the endpoint cannot be used to enumerate codes");
  }
});

test("a shared handset holds the referral for a person instead of paying it", async () => {
  reset();
  // The friend's phone was the referrer's last week.
  devices.push({ id: "d1", userId: "friend", sharedFromUserId: "customer", sharedAt: new Date() });

  const code = await referralsLib.referralCodeFor("customer");
  const claimed = await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  assert.equal(claimed.ok, true);
  assert.equal(referrals[0].heldForReview, true);
  assert.deepEqual((referrals[0].riskFlags as { flags: string[] }).flags, ["SHARED_DEVICE"]);

  bookings.push({
    id: "friend-order", userId: "friend", status: "COMPLETED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery", total: 100, totalCents: 10_000,
    vendorId: null, vendor: null, createdAt: new Date(),
  });
  markFixtureLive("friend-order");await earn.earnOnCompletion("friend-order");
  assert.equal(entries.filter((e) => String(e.kind).startsWith("REFERRAL")).length, 0, "nothing is promised");
  assert.equal(referrals[0].status, "QUALIFIED");
});

test("a referrer over the velocity limit is held, not silently paid or silently dropped", async () => {
  reset();
  const code = await referralsLib.referralCodeFor("customer");

  // Two already paid inside the window; the limit for this suite is two.
  referrals.push(
    { id: "r-a", code, referrerId: "customer", refereeId: "x", status: "REWARDED", heldForReview: false, createdAt: new Date() },
    { id: "r-b", code, referrerId: "customer", refereeId: "y", status: "REWARDED", heldForReview: false, createdAt: new Date() },
  );

  await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  bookings.push({
    id: "friend-order", userId: "friend", status: "COMPLETED", paymentStatus: "PAID",
    type: "GROCERY", fulfillment: "delivery", total: 100, totalCents: 10_000,
    vendorId: null, vendor: null, createdAt: new Date(),
  });
  markFixtureLive("friend-order");await earn.earnOnCompletion("friend-order");

  const referral = referrals.find((r) => r.refereeId === "friend")!;
  assert.equal(referral.heldForReview, true);
  assert.deepEqual((referral.riskFlags as { flags: string[] }).flags, ["VELOCITY"]);
  assert.equal(entries.filter((e) => String(e.kind).startsWith("REFERRAL")).length, 0);
});

test("an operator decides a held referral, and always with a reason", async () => {
  reset();
  devices.push({ id: "d1", userId: "friend", sharedFromUserId: "customer", sharedAt: new Date() });
  const code = await referralsLib.referralCodeFor("customer");
  await referralsLib.claimReferral({ refereeId: "friend", code: code! });

  const noReason = await adminRoute.POST(req("operator", { action: "referral", referralId: referrals[0].id, approve: true, reason: "ok" }));
  assert.equal(noReason.status, 400, "a decision with no explanation is not a decision");

  bookings.push({...syntheticLivePayment("friend-approve",10000),userId:"friend",type:"GROCERY",fulfillment:"delivery",createdAt:new Date(Date.now()-8*86_400_000)});
  await referralsLib.qualifyReferral("friend","friend-approve",new Date(Date.now()-8*86_400_000));
  const res = await adminRoute.POST(req("operator", {
    action: "referral", referralId: referrals[0].id, approve: true,
    reason: "Spoke to both people; they are flatmates sharing one phone.",
  }));
  assert.equal(res.status, 200);
  assert.equal(referrals[0].status, "REWARDED");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 2500);
});

test("a rejected referral voids the credit it was promised", async () => {
  reset();
  devices.push({ id: "d1", userId: "friend", sharedFromUserId: "customer", sharedAt: new Date() });
  const code = await referralsLib.referralCodeFor("customer");
  await referralsLib.claimReferral({ refereeId: "friend", code: code! });
  // Pretend it had been promised before the hold was applied.
  await ledger.grantReward({
    userId: "customer", amountCents: 2500, kind: "REFERRAL_REFERRER",
    reason: "Referral credit", reference: `referral:${referrals[0].id}:referrer`,
    referralId: String(referrals[0].id), pending: true,
  });

  await referralsLib.decideHeldReferral({
    referralId: String(referrals[0].id), approve: false,
    reason: "Both accounts are the same person on one handset.",
  });
  assert.equal(referrals[0].status, "REJECTED");
  assert.equal((await ledger.rewardBalance("customer")).pendingCents, 0);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
});

// --------------------------------------------------------------------- surfaces

test("the rewards screen shows the balance, the terms and the expiry dates", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  const res = await rewardsRoute.GET(req("customer"));
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.enabled, true);
  assert.ok(data.balance.availableCents > 0);
  assert.equal(data.balance.lots.every((lot: Row) => lot.expiresAt !== null), true);
  assert.ok(data.terms.lines.some((line: string) => line.includes("expires")));
  assert.ok(data.terms.lines.some((line: string) => line.includes("taken back if that order is refunded")));
  assert.equal(data.terms.version, config.REWARD_RULES_VERSION);
  assert.ok(data.referral.code);
  assert.equal(data.tier.windowDays, config.TIER_WINDOW_DAYS);
  // Every reward reads as a sentence rather than a code.
  assert.equal(data.history.every((row: Row) => !/^[A-Z_]+$/.test(String(row.reason))), true);
});

test("rewards are read-only to the person who has them", async () => {
  reset();
  assert.equal("POST" in rewardsRoute, false);
  assert.equal("PATCH" in rewardsRoute, false);
  assert.equal((await rewardsRoute.GET(req(undefined))).status, 401);
});

test("one account cannot see another's rewards", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  const data = await (await rewardsRoute.GET(req("other"))).json();
  assert.equal(data.balance.availableCents, 0);
  assert.equal(data.history.length, 0);
});

test("claiming a code needs a signed-in caller and is rate limited", async () => {
  reset();
  const code = await referralsLib.referralCodeFor("customer");
  assert.equal((await referralRoute.POST(req(undefined, { code }))).status, 401);

  let refused = 0;
  for (let i = 0; i < 8; i++) {
    const res = await referralRoute.POST(req("friend", { code: "NWZZZZZZ" }));
    if (res.status === 429) refused++;
  }
  assert.ok(refused > 0, "guessing codes is not free");
});

test("an operator sees what the platform is giving away, with the window stated", async () => {
  reset();
  markFixtureLive("order");await earn.earnOnCompletion("order");
  const res = await adminRoute.GET(req("operator"));
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(data.window.days, 30);
  assert.ok(data.granted.cents > 0);
  assert.equal(data.config.approved, false, "none of these rates are approved commercial policy");
  // The number that matters: credit granted and not spent is a liability.
  assert.equal(data.outstandingLiabilityCents, (await ledger.rewardBalance("customer")).availableCents);
});

test("an ordinary actor cannot reach the operator view", async () => {
  reset();
  assert.equal((await adminRoute.GET(req("customer"))).status, 401);
  assert.equal((await adminRoute.POST(req("customer", { action: "grant", userId: "customer", amountCents: 100_000, reason: "give me money" }))).status, 401);
});

test("an operator grant is bounded and carries its reason to the customer", async () => {
  reset();
  const tooMuch = await adminRoute.POST(req("operator", {
    action: "grant", userId: "customer", amountCents: 600_000, reason: "Apology for a very bad day",
  }));
  assert.equal(tooMuch.status, 400);

  const res = await adminRoute.POST(req("operator", {
    action: "grant", userId: "customer", amountCents: 5000, reason: "Apology: the order arrived cold.",
  }));
  assert.equal(res.status, 200);
  const granted = entries.find((e) => e.kind === "OPERATOR_GRANT")!;
  assert.equal(granted.reason, "Apology: the order arrived cold.");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 5000);
});

test("with rewards switched off nothing is earned, nothing is spent, and the screen says so", async () => {
  reset();
  // The default posture. A rewards system that gives money away because a default
  // was left in place is a rewards system nobody agreed to.
  const previous = process.env.NOWWW_REWARDS_ENABLED;
  delete process.env.NOWWW_REWARDS_ENABLED;
  try {
    assert.equal(config.rewardsConfig().enabled, false);
    assert.deepEqual(await earn.earnOnCompletion("order"), {
      cashbackCents: 0, missionCents: 0, welcomeCents: 0,
      missionsCompleted: [], referralQualified: false,
    });
    assert.equal(entries.length, 0, "earning writes nothing at all");
    assert.equal(await grant(1000, "off"), null);

    const reserved = await ledger.reserveCredit({
      userId: "customer", bookingId: "order", requestedCents: 100, orderTotalCents: 20_000,
    });
    assert.equal(reserved.ok, false);

    const claim = await referralRoute.POST(req("friend", { code: "NWABCDEF" }));
    assert.equal(claim.status, 409);

    const data = await (await rewardsRoute.GET(req("customer"))).json();
    assert.equal(data.enabled, false);
    // Told the difference between "you have nothing" and "this is not running".
    assert.match(data.terms.lines[0], /not running in this pilot/);
    assert.match(data.referral.note, /not running/);
  } finally {
    if (previous === undefined) delete process.env.NOWWW_REWARDS_ENABLED;
    else process.env.NOWWW_REWARDS_ENABLED = previous;
  }
});

// ------------------------------------------------------------------ redemption

/** An order that has not been paid for yet, which is the only kind credit fits. */
function unpaidOrder(overrides: Row = {}) {
  bookings = [{
    id: "order", userId: "customer", status: "PENDING", paymentStatus: "UNPAID",
    type: "GROCERY", fulfillment: "delivery", total: 200, totalCents: 20_000,
    creditAppliedCents: 0, stripeSessionId: null, paymentProvider: null,
    vendorId: "store", vendor: { businessName: "Umhlanga Fresh", proposalOnly: false },
    createdAt: new Date(), ...overrides,
  }];
  return bookings[0];
}

test("credit reduces what is charged and leaves the order's value alone", async () => {
  reset();
  unpaidOrder();
  await grant(5000, "lot");

  const outcome = await redemption.applyCreditToBooking({
    bookingId: "order", userId: "customer", requestedCents: 5000,
  });
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;

  assert.equal(outcome.creditAppliedCents, 5000);
  assert.equal(outcome.amountDueCents, 15_000);
  // The order is still worth R200. The merchant is owed the same goods value, and
  // the immutable order lines still add up to what the customer agreed to.
  assert.equal(bookings[0].totalCents, 20_000);
  assert.equal(bookings[0].creditAppliedCents, 5000);
  assert.equal(redemption.amountDueCents(bookings[0] as never), 15_000);
  assert.ok(auditEvents.some((e) => e.event === "CREDIT_APPLIED"));
});

test("credit is capped by the policy, the order and the provider's floor", async () => {
  reset();
  unpaidOrder({ totalCents: 20_000 });
  await grant(50_000, "plenty");

  const outcome = await redemption.applyCreditToBooking({
    bookingId: "order", userId: "customer", requestedCents: 50_000,
  });
  assert.equal(outcome.ok, true);
  if (!outcome.ok) return;
  assert.equal(outcome.creditAppliedCents, 10_000, "half of the order, as the policy allows");

  // A tiny order cannot be paid entirely with credit: providers reject trivial
  // charges, and failing at the provider is worse than saying so here.
  reset();
  unpaidOrder({ totalCents: 600, total: 6 });
  await grant(5000, "plenty");
  const small = await redemption.applyCreditToBooking({
    bookingId: "order", userId: "customer", requestedCents: 5000,
  });
  assert.equal(small.ok, true);
  if (small.ok) assert.equal(small.creditAppliedCents, 100, "leaves R5 on the card");

  reset();
  unpaidOrder({ totalCents: 500, total: 5 });
  await grant(5000, "plenty");
  const tiny = await redemption.applyCreditToBooking({
    bookingId: "order", userId: "customer", requestedCents: 5000,
  });
  assert.equal(tiny.ok, false);
  if (!tiny.ok) assert.match(tiny.reason, /too small/);
});

test("credit cannot be applied once checkout has started, or after payment", async () => {
  reset();
  unpaidOrder({ stripeSessionId: "cs_open" });
  await grant(5000, "lot");
  const started = await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 1000 });
  assert.equal(started.ok, false);
  if (!started.ok) assert.match(started.reason, /Checkout has already started/);

  reset();
  unpaidOrder({ paymentStatus: "PAID" });
  await grant(5000, "lot");
  const paid = await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 1000 });
  assert.equal(paid.ok, false);
  if (!paid.ok) assert.equal(paid.status, 409);

  // And the credit is still there, not quietly consumed by the refusal.
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 5000);
});

test("credit cannot be applied to a proposal listing, where no money moves", async () => {
  reset();
  unpaidOrder({ vendor: { businessName: "Corner Store", proposalOnly: true } });
  await grant(5000, "lot");
  const outcome = await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 1000 });
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.match(outcome.reason, /pilot store/);
});

test("credit cannot be applied to someone else's order, and they are not told it exists", async () => {
  reset();
  unpaidOrder();
  const outcome = await redemption.applyCreditToBooking({ bookingId: "order", userId: "other", requestedCents: 100 });
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.status, 404);
    assert.match(outcome.reason, /not found/);
  }
});

test("applying credit twice to the same order is refused rather than doubled", async () => {
  reset();
  unpaidOrder();
  await grant(5000, "lot");
  assert.equal((await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 2000 })).ok, true);

  const again = await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 2000 });
  assert.equal(again.ok, false);
  assert.equal(bookings[0].creditAppliedCents, 2000);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 3000);
});

test("taking the credit back off gives it back and restores the amount due", async () => {
  reset();
  unpaidOrder();
  await grant(5000, "lot");
  await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 5000 });
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);

  const removed = await redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" });
  assert.equal(removed.ok, true);
  if (removed.ok) assert.equal(removed.amountDueCents, 20_000);
  assert.equal(bookings[0].creditAppliedCents, 0);
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 5000);
  assert.ok(auditEvents.some((e) => e.event === "CREDIT_RELEASED"));
});

test("credit cannot be taken back off once checkout has started", async () => {
  reset();
  unpaidOrder();
  await grant(5000, "lot");
  await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 5000 });

  // The provider session was opened for the amount due *with* the credit. Removing
  // it now would leave the customer paying one amount and the platform expecting
  // another, which settlement refuses — correct, but it strands a real payment.
  bookings[0].stripeSessionId = "cs_open";
  bookings[0].paymentProvider = "stripe";
  bookings[0].paymentStatus = "PENDING";

  const removed = await redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" });
  assert.equal(removed.ok, false);
  if (!removed.ok) {
    assert.equal(removed.status, 409);
    assert.match(removed.reason, /Checkout has already started/);
  }
  assert.equal(bookings[0].creditAppliedCents, 5000, "and the credit stays committed");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 0);
});

test("credit cannot be taken off someone else's order", async () => {
  reset();
  unpaidOrder();
  await grant(5000, "lot");
  await redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: 5000 });

  const outcome = await redemption.removeCreditFromBooking({ bookingId: "order", userId: "other" });
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.status, 404);
  assert.equal(bookings[0].creditAppliedCents, 5000);
});

test("the redeem endpoint says what is possible before anyone commits to it", async () => {
  reset();
  unpaidOrder();
  await grant(3000, "lot");

  const res = await redeemRoute.GET(new Request("https://nowww.invalid/api/rewards/redeem?bookingId=order", {
    headers: { "x-nowww-user-id": "customer" },
  }));
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.totalCents, 20_000);
  assert.equal(data.availableCents, 3000);
  // The lower of the policy cap, what the order can take and what they have.
  assert.equal(data.maxApplicableCents, 3000);
  assert.equal(data.canApply, true);
  assert.equal(data.maxRedeemPercent, 50);
});

test("the redeem endpoint needs a signed-in caller", async () => {
  reset();
  unpaidOrder();
  const res = await redeemRoute.POST(new Request("https://nowww.invalid/api/rewards/redeem", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bookingId: "order", creditCents: 1000 }),
  }));
  assert.equal(res.status, 401);
});

test("unproven historical PAID row cannot create a new reward liability",async()=>{
 reset();const result=await earn.earnOnCompletion("order");assert.equal(result.cashbackCents,0);assert.equal(entries.length,0);
});

test("matured referral on a historical unverified PAID booking is neither granted nor voided",async()=>{
 reset();const code=await referralsLib.referralCodeFor("customer");await referralsLib.claimReferral({refereeId:"friend",code:code!});
 bookings.push({...syntheticLivePayment("friend-legacy",10000),userId:"friend",type:"GROCERY",vendorId:null,createdAt:new Date()});
 await earn.earnOnCompletion("friend-legacy");
 const referral=referrals[0];
 bookings.find(b=>b.id==="friend-legacy")!.paymentEvents=[];
 const before=structuredClone(entries);
 assert.deepEqual(await referralsLib.releaseMaturedReferrals(new Date(Date.now()+8*86_400_000)),{released:0,rejected:0});
 assert.equal(referral.status,"QUALIFIED");assert.deepEqual(entries,before);
});

test("historical PAID rows do not elevate verified tier, mission or badges",async()=>{
 reset();markFixtureLive("order");
 for(let i=0;i<12;i++)bookings.push({...bookings[0],id:`legacy-${i}`,paymentEvents:[],type:"RIDE",fulfillment:"collection"});
 const tier=await earn.tierSnapshot("customer");
 assert.equal(tier.ordersInWindow,1);assert.equal(tier.tier,"bronze");
 assert.equal((await earn.missionSnapshot("customer")).find(m=>m.id==="try-collection")?.complete,false);
 assert.equal((await earn.badgesFor("customer")).find(b=>b.id==="regular")?.earned,false);
 const result=await earn.earnOnCompletion("order");assert.equal(result.cashbackCents,0,"unknown historic tier holds tier-dependent cashback");
 assert.equal(result.missionsCompleted.includes("try-collection"),false);
 assert.equal(result.welcomeCents,0,"unknown historic first order is not inferred");
});

test("referral cannot qualify on an unverified or foreign completed order",async()=>{
 reset();const code=await referralsLib.referralCodeFor("customer");await referralsLib.claimReferral({refereeId:"friend",code:code!});
 assert.equal(await referralsLib.qualifyReferral("friend","order"),null);
 markFixtureLive("order");assert.equal(await referralsLib.qualifyReferral("friend","order"),null);
 assert.equal(referrals[0].status,"PENDING");assert.equal(entries.length,0);
});

test("operator cannot approve a referral before the friend's verified completed order",async()=>{
 reset();devices.push({id:"shared",userId:"friend",sharedFromUserId:"customer"});
 const code=await referralsLib.referralCodeFor("customer");await referralsLib.claimReferral({refereeId:"friend",code:code!});
 const r=await adminRoute.POST(req("operator",{action:"referral",referralId:referrals[0].id,approve:true,reason:"Synthetic decision to verify"}));
 assert.equal(r.status,409);assert.equal(referrals[0].status,"PENDING");assert.equal(entries.length,0);
});

test("held approval and matured release preserve ambiguous or foreign qualifying records",async()=>{
 reset();const code=await referralsLib.referralCodeFor("customer");await referralsLib.claimReferral({refereeId:"friend",code:code!});
 markFixtureLive("order");
 Object.assign(referrals[0],{status:"QUALIFIED",heldForReview:true,qualifiedBookingId:"order",qualifiedAt:new Date(Date.now()-8*86_400_000)});
 const response=await adminRoute.POST(req("operator",{action:"referral",referralId:referrals[0].id,approve:true,reason:"Synthetic decision to verify"}));
 assert.equal(response.status,409);assert.equal(entries.length,0);
 referrals[0].heldForReview=false;
 assert.deepEqual(await referralsLib.releaseMaturedReferrals(),{released:0,rejected:0});
 assert.equal(referrals[0].status,"QUALIFIED");
});

test("a historical ledger refund flag alone does not prove a full refund", async()=>{
 const {rewardPaymentVerdict,VERIFIED_FULL_LIVE_REFUND}=await import("../lib/rewards/payment-qualification");
 const row=syntheticLivePayment("refund-example",10000);
 assert.equal(rewardPaymentVerdict({...row,paymentStatus:"REFUNDED"}),"REVIEW");
 const refund={bookingId:row.id,provider:"stripe",providerEventId:"evt_refund",type:"charge.refunded",status:"PROCESSED",paymentIntentId:row.stripePaymentIntentId,amountCents:10000,currency:"zar",detail:VERIFIED_FULL_LIVE_REFUND};
 assert.equal(rewardPaymentVerdict({...row,paymentStatus:"REFUNDED",paymentEvents:[...row.paymentEvents,refund]}),"REFUNDED_VERIFIED");
 assert.equal(rewardPaymentVerdict({...row,paymentEvents:[...row.paymentEvents,refund]}),"REVIEW");
 for(const patch of [{amountCents:9999},{detail:"historical flag"},{paymentIntentId:"pi_other"},{provider:"paystack"},{bookingId:"foreign"}]){
  assert.equal(rewardPaymentVerdict({...row,paymentStatus:"REFUNDED",paymentEvents:[...row.paymentEvents,{...refund,...patch}]}),"REVIEW");
 }
});

test("exact Paystack refund evidence binds attempt, refund id and transaction",async()=>{
 const {rewardPaymentVerdict,VERIFIED_FULL_LIVE_REFUND}=await import("../lib/rewards/payment-qualification");
 const {canonicalPaystackReference}=await import("../lib/payment-provenance");
 const id="ps-case",reference=canonicalPaystackReference(id,"live");
 const attempt={bookingId:id,reference,mode:"live",transactionId:"123",amountCents:10000,currency:"ZAR",status:"PAID",refundId:"456",refundStatus:"processed"};
 const charge={bookingId:id,provider:"paystack",providerEventId:`paystack:charge:${reference}`,type:"charge.success",status:"PROCESSED",amountCents:10000,currency:"zar",paymentIntentId:"123"};
 const refund={bookingId:id,provider:"paystack",providerEventId:"paystack:refund:456",type:"refund.processed",status:"PROCESSED",amountCents:10000,currency:"zar",paymentIntentId:"123",detail:VERIFIED_FULL_LIVE_REFUND};
 const row={id,status:"COMPLETED",paymentStatus:"REFUNDED",paymentProvider:"paystack",total:100,totalCents:10000,creditAppliedCents:0,currency:"zar",paystackAttempt:attempt,paymentEvents:[charge,refund]};
 assert.equal(rewardPaymentVerdict(row),"REFUNDED_VERIFIED");
 for(const patch of [{refundId:"457"},{refundStatus:"pending"},{mode:"test"}])assert.notEqual(rewardPaymentVerdict({...row,paystackAttempt:{...attempt,...patch}}),"REFUNDED_VERIFIED");
 assert.equal(rewardPaymentVerdict({...row,paymentStatus:"PAID"}),"REVIEW");
});

test("a private reward response must match its owner and exact summary shape",async()=>{
 const {matchesRewardSummary}=await import("../lib/rewards/receipt");
 const valid={scope:"self",ownerId:"customer",authSubject:"subject-A",enabled:true,historyReviewRequired:false,
  balance:{availableCents:100,pendingCents:0,reservedCents:0,reviewCents:0,reviewReservedCents:0,reviewLotCount:0},tier:{label:"Bronze",ordersInWindow:1,windowDays:90},
  referral:{code:null,note:"Synthetic note"},terms:{version:"v1",enabled:true,lines:["Synthetic terms"]}};
 assert.equal(matchesRewardSummary(valid,{ownerId:"customer",authSubject:"subject-A"}),true);
 assert.equal(matchesRewardSummary(valid,{ownerId:"other"}),false);
 assert.equal(matchesRewardSummary(valid,{authSubject:"subject-B"}),false);
 assert.equal(matchesRewardSummary({...valid,balance:{...valid.balance,availableCents:NaN}},{ownerId:"customer"}),false);
 assert.equal(matchesRewardSummary({...valid,terms:["wrong shape"]},{ownerId:"customer"}),false);
 assert.equal(matchesRewardSummary({...valid,historyReviewRequired:undefined},{ownerId:"customer"}),false);
 const res=await rewardsRoute.GET(req("customer"));
 assert.equal(res.status,200);assert.match(res.headers.get("cache-control")??"",/private.*no-store/);
 const payload=await res.json();assert.equal(payload.ownerId,"customer");assert.equal(payload.scope,"self");
});

test("historical posted order credit without provenance is visible but cannot fund another checkout",async()=>{
 reset();
 entries.push({id:"legacy-lot",userId:"customer",kind:"ORDER_CASHBACK",status:"POSTED",lotId:null,amountCents:2500,currency:"zar",reference:"cashback:order",bookingId:"order",ruleId:"legacy",createdAt:new Date(),expiresAt:null});
 const b=await ledger.rewardBalance("customer");
 assert.equal(b.availableCents,0);
 assert.equal((b as unknown as {reviewCents:number}).reviewCents,2500);
 const applied=await ledger.reserveCredit({userId:"customer",bookingId:"other-order",requestedCents:500,orderTotalCents:10000});
 assert.equal(applied.ok,false);
 assert.equal(entries.length,1);
});
test("historical posted referral from a foreign or unverified order cannot become spendable",async()=>{
 reset();entries.push({id:"legacy-ref",userId:"customer",kind:"REFERRAL_REFERRER",status:"POSTED",lotId:null,amountCents:2500,currency:"zar",reference:"referral:unknown:referrer",referralId:"unknown",bookingId:"order",ruleId:"legacy",createdAt:new Date(),expiresAt:null});
 assert.equal((await ledger.rewardBalance("customer")).availableCents,0);
 assert.equal((await ledger.reserveCredit({userId:"customer",bookingId:"another",requestedCents:500,orderTotalCents:10000})).ok,false);
});

test("operator credit review is read-only, exact-owner and redacted",async()=>{
 reset();
 entries.push({id:"review-lot",userId:"customer",kind:"ORDER_CASHBACK",status:"POSTED",lotId:null,amountCents:1234,currency:"zar",reference:"secret-ref",bookingId:"order",referralId:null,ruleId:"legacy",createdAt:new Date(),expiresAt:null,detail:{privateData:"secret-provider-data"}});
 const {GET}=await import("../app/api/admin/reward-credit-review/route");
 const endpoint=(actor:string,owner:string)=>new Request("https://nowww.invalid/api/admin/reward-credit-review?ownerId="+owner,{headers:{"x-nowww-user-id":actor}});
 assert.ok([401,403].includes((await GET(endpoint("customer","customer"))).status));
 assert.equal((await GET(endpoint("operator","customer&ownerId=other"))).status,400);
 const response=await GET(endpoint("operator","customer"));assert.equal(response.status,200);assert.match(response.headers.get("cache-control")??"",/private, no-store/);
 const data=await response.json();assert.equal(data.readOnly,true);assert.equal(data.ownerId,"customer");
 assert.equal(data.inventory[0].availableCents,0);assert.equal(data.inventory[0].reviewCents,1234);
 assert.doesNotMatch(JSON.stringify(data),/secret-ref|secret-provider-data/);assert.equal(entries.length,1);
});
