import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

// Isolated: no database. A rewards scheme is only worth what its arithmetic is,
// so this suite is mostly arithmetic — caps, expiry, reversal and the promise
// that awarding the same thing twice is not a bonus.
Object.assign(process.env, { NODE_ENV: "test" });

type Row = Record<string, unknown>;

let booking: Row;
let entries: Row[];
let sequence = 0;

function reset() {
  booking = {
    id: "booking", userId: "customer", status: "COMPLETED", paymentStatus: "PAID",
    total: 250, totalCents: 25_000, currency: "zar",
  };
  entries = [];
}
reset();

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR") return (value as Row[]).some((clause) => matches(row, clause));
    if (value && typeof value === "object" && !(value instanceof Date)) {
      const op = value as Row;
      if ("gt" in op) {
        const left = row[key];
        if (left == null) return false;
        return left instanceof Date
          ? left.getTime() > (op.gt as Date).getTime()
          : Number(left) > Number(op.gt);
      }
      if ("gte" in op) return row[key] != null && (row[key] as Date).getTime() >= (op.gte as Date).getTime();
      if ("lte" in op) return row[key] != null && (row[key] as Date).getTime() <= (op.lte as Date).getTime();
      return true;
    }
    return row[key] === value;
  });
}

Object.assign(globalThis, {
  prisma: {
    booking: {
      findUnique: async ({ where }: { where: Row }) =>
        where.id === booking.id ? structuredClone(booking) : null,
    },
    rewardEntry: {
      create: async ({ data }: { data: Row }) => {
        if (entries.some((row) => row.reference === data.reference)) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const row = { id: `reward${++sequence}`, createdAt: new Date(), reversedAt: null, ...data };
        entries.push(row);
        return structuredClone(row);
      },
      findMany: async ({ where, take }: { where: Row; take?: number }) =>
        entries.filter((row) => matches(row, where)).slice(0, take ?? 200).map((row) => structuredClone(row)),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = entries.find((entry) => entry.id === where.id)!;
        Object.assign(row, data);
        return structuredClone(row);
      },
    },
  },
});

const rewards = await import("../lib/rewards");

const env = (patch: Record<string, string | undefined>) => {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
};

beforeEach(() => {
  reset();
  env({
    NOWWW_REWARD_EARN_RATE: undefined,
    NOWWW_REWARD_MAX_PER_BOOKING_CENTS: undefined,
    NOWWW_REWARD_DAILY_CAP_CENTS: undefined,
    NOWWW_REWARD_EXPIRY_DAYS: undefined,
  });
});

test("a completed order earns the configured share of what was paid", async () => {
  // R250 at the default 2%.
  assert.equal(await rewards.awardForCompletedBooking("booking"), 500);
  assert.equal(await rewards.rewardBalanceCents("customer"), 500);
  assert.equal(entries[0].kind, "ORDER_CREDIT");
  assert.equal(entries[0].bookingId, "booking");
});

test("awarding the same order twice is not a bonus", async () => {
  assert.equal(await rewards.awardForCompletedBooking("booking"), 500);
  assert.equal(await rewards.awardForCompletedBooking("booking"), 0);
  assert.equal(await rewards.awardForCompletedBooking("booking"), 0);
  assert.equal(await rewards.rewardBalanceCents("customer"), 500);
  assert.equal(entries.length, 1);
});

test("an order that is not completed, not paid, or refunded earns nothing", async () => {
  for (const patch of [
    { status: "ASSIGNED" },
    { status: "CANCELLED" },
    { paymentStatus: "UNPAID" },
    { paymentStatus: "REFUNDED" },
  ]) {
    reset();
    Object.assign(booking, patch);
    assert.equal(await rewards.awardForCompletedBooking("booking"), 0, JSON.stringify(patch));
  }
  assert.equal(entries.length, 0);
});

test("one order cannot earn more than the per-order cap", async () => {
  env({ NOWWW_REWARD_MAX_PER_BOOKING_CENTS: "300" });
  booking.totalCents = 1_000_000;
  assert.equal(await rewards.awardForCompletedBooking("booking"), 300);
});

test("one account cannot earn more than the daily cap, however many orders", async () => {
  env({ NOWWW_REWARD_DAILY_CAP_CENTS: "700" });
  assert.equal(await rewards.awardForCompletedBooking("booking"), 500);

  booking.id = "booking2";
  assert.equal(await rewards.awardForCompletedBooking("booking2"), 200, "clipped to what is left of the day");

  booking.id = "booking3";
  assert.equal(await rewards.awardForCompletedBooking("booking3"), 0);
  assert.equal(await rewards.rewardBalanceCents("customer"), 700);
});

// An empty variable is how .env.example ships every key, and Number("") is 0.
// Reading that as "award nothing" would give a deployment that copied the
// example file a rewards scheme that looks configured and pays nobody.
test("an empty setting means unset, not zero", async () => {
  env({ NOWWW_REWARD_EARN_RATE: "" });
  assert.equal(rewards.rewardConfig().earnRate, 0.02);
  assert.equal(await rewards.awardForCompletedBooking("booking"), 500);
});

test("earning can be turned off without a deploy", async () => {
  env({ NOWWW_REWARD_EARN_RATE: "0" });
  assert.equal(await rewards.awardForCompletedBooking("booking"), 0);
  assert.equal(entries.length, 0);
  assert.match(rewards.rewardTerms(), /not being earned/);
});

test("expired credit is not spendable and is still shown on the statement", async () => {
  env({ NOWWW_REWARD_EXPIRY_DAYS: "30" });
  await rewards.awardForCompletedBooking("booking");
  assert.equal(await rewards.rewardBalanceCents("customer"), 500);

  const later = new Date(Date.now() + 31 * 86_400_000);
  assert.equal(await rewards.rewardBalanceCents("customer", later), 0);

  const statement = await rewards.rewardStatement("customer", 50, later);
  assert.equal(statement.balanceCents, 0);
  assert.equal(statement.entries.length, 1, "where it went has to stay answerable");
  assert.equal(statement.entries[0].amountCents, 500);
});

test("a refund takes the credit back, and expires with what it reversed", async () => {
  env({ NOWWW_REWARD_EXPIRY_DAYS: "30" });
  await rewards.awardForCompletedBooking("booking");

  assert.equal(await rewards.reverseBookingRewards("booking"), 500);
  assert.equal(await rewards.rewardBalanceCents("customer"), 0);
  assert.equal(entries[1].kind, "REVERSAL");
  assert.equal(entries[1].amountCents, -500);
  assert.notEqual(entries[0].reversedAt, null);

  // The reversal carries the original's expiry, so a balance read after the
  // credit would have lapsed does not subtract it a second time.
  const later = new Date(Date.now() + 31 * 86_400_000);
  assert.equal(await rewards.rewardBalanceCents("customer", later), 0);
});

test("reversing twice does not take back more than was given", async () => {
  await rewards.awardForCompletedBooking("booking");
  assert.equal(await rewards.reverseBookingRewards("booking"), 500);
  assert.equal(await rewards.reverseBookingRewards("booking"), 0);
  assert.equal(await rewards.rewardBalanceCents("customer"), 0);
  assert.equal(entries.filter((row) => row.kind === "REVERSAL").length, 1);
});

test("credit already spent is not clawed into a debt", async () => {
  await rewards.awardForCompletedBooking("booking");
  // The customer spends it.
  entries.push({
    id: "spend", userId: "customer", kind: "REDEMPTION", amountCents: -500,
    reference: "spend", detail: "Spent", expiresAt: null, reversedAt: null, createdAt: new Date(),
  });
  assert.equal(await rewards.rewardBalanceCents("customer"), 0);

  // The order is then refunded. There is nothing left to take back, and the
  // person is not pushed into a balance they never agreed to.
  assert.equal(await rewards.reverseBookingRewards("booking"), 0);
  assert.equal(await rewards.rewardBalanceCents("customer"), 0);
  assert.equal(entries.filter((row) => row.kind === "REVERSAL").length, 0);
  // The original is still marked as dealt with, so the sweep stops finding it.
  assert.notEqual(entries[0].reversedAt, null);
});

test("a balance never goes negative", async () => {
  entries.push({
    id: "odd", userId: "customer", kind: "CLAWBACK", amountCents: -900,
    reference: "odd", detail: "Operator clawback", expiresAt: null, reversedAt: null, createdAt: new Date(),
  });
  assert.equal(await rewards.rewardBalanceCents("customer"), 0);
});

test("the terms say the rate, the caps and the expiry actually in force", async () => {
  env({
    NOWWW_REWARD_EARN_RATE: "0.05",
    NOWWW_REWARD_MAX_PER_BOOKING_CENTS: "2500",
    NOWWW_REWARD_DAILY_CAP_CENTS: "7500",
    NOWWW_REWARD_EXPIRY_DAYS: "60",
  });
  const terms = rewards.rewardTerms();
  assert.match(terms, /5%/);
  assert.match(terms, /R25 per order/);
  assert.match(terms, /R75 a day/);
  assert.match(terms, /60 days/);
  assert.match(terms, /refunded/);
});

test("a nonsensical configuration falls back to the documented default", async () => {
  for (const bad of ["-1", "0.9", "not a number", "", "   "]) {
    env({ NOWWW_REWARD_EARN_RATE: bad });
    assert.equal(rewards.rewardConfig().earnRate, 0.02, `rate accepted: ${bad}`);
  }
  for (const bad of ["-100", "1.5", "abc"]) {
    env({ NOWWW_REWARD_MAX_PER_BOOKING_CENTS: bad });
    assert.equal(rewards.rewardConfig().maxPerBookingCents, 5_000, `cap accepted: ${bad}`);
  }
});

test("the statement shows what is about to expire", async () => {
  env({ NOWWW_REWARD_EXPIRY_DAYS: "10" });
  await rewards.awardForCompletedBooking("booking");
  const statement = await rewards.rewardStatement("customer");
  assert.equal(statement.balanceCents, 500);
  assert.equal(statement.expiringSoonCents, 500);
  assert.equal(statement.currency, "zar");
});
