import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Intentionally fail, rather than silently skip, when the dedicated database
// is absent. Never point this suite at a staging or production database.
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname), "Only a local disposable database is allowed");
assert.equal(databaseUrl.pathname, "/nowww_ci", "Integration database must be named nowww_ci");

// The unit suite proves the arithmetic. This proves the guarantee the
// arithmetic rests on: that the unique reference, not the application, is what
// stops the same order being rewarded twice.
Object.assign(process.env, { NODE_ENV: "test", NOWWW_REWARD_EARN_RATE: "0.02" });

const { prisma } = await import("../../lib/prisma");
const rewards = await import("../../lib/rewards");
const ledger = await import("../../lib/ledger");

const run = randomUUID().slice(0, 8);
const id = (name: string) => `reward-${run}-${name}`;

before(async () => {
  await prisma.user.create({ data: {
    id: id("customer"), name: "CI customer", email: `${id("customer")}@example.invalid`, phone: id("customer"),
  } });
  await prisma.booking.create({ data: {
    id: id("booking"), userId: id("customer"), type: "GROCERY", status: "COMPLETED",
    paymentStatus: "PAID", total: 250, totalCents: 25_000,
    orderLines: { create: { nameSnapshot: "Basket", unitCents: 20_000, quantity: 1, lineTotalCents: 20_000 } },
  } });
});

after(async () => {
  try {
    await prisma.rewardEntry.deleteMany({ where: { userId: id("customer") } });
    await prisma.booking.deleteMany({ where: { id: id("booking") } });
    await prisma.user.deleteMany({ where: { id: id("customer") } });
  } finally {
    await prisma.$disconnect();
  }
});

test("ten concurrent awards for one order leave exactly one entry", async () => {
  // A retried request, a duplicate webhook and a second sweep can all land at
  // once. The unique reference is what has to hold here.
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => rewards.awardForCompletedBooking(id("booking"))),
  );
  const awarded = results
    .filter((r) => r.status === "fulfilled")
    .reduce((sum, r) => sum + (r as PromiseFulfilledResult<number>).value, 0);

  assert.equal(awarded, 500, "one award of 2% of R250, however many callers asked");
  const entries = await prisma.rewardEntry.findMany({ where: { bookingId: id("booking") } });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, "ORDER_CREDIT");
  assert.equal(await rewards.rewardBalanceCents(id("customer")), 500);
});

test("a refund returns the credit through the money ledger's own path", async () => {
  // Nothing calls the rewards module here: the refund path does, which is the
  // point. Any future refund route that reverses the ledger returns credit too.
  await ledger.postSettlement(id("booking"));
  await prisma.booking.update({ where: { id: id("booking") }, data: { paymentStatus: "REFUNDED" } });
  await ledger.postFullRefundReversal(id("booking"), "Test refund");

  assert.equal(await rewards.rewardBalanceCents(id("customer")), 0);
  const reversal = await prisma.rewardEntry.findFirstOrThrow({
    where: { bookingId: id("booking"), kind: "REVERSAL" },
  });
  assert.equal(reversal.amountCents, -500);

  // The original is marked dealt with, and both entries remain readable: the
  // statement has to be able to answer "where did my credit go?".
  const original = await prisma.rewardEntry.findFirstOrThrow({
    where: { bookingId: id("booking"), kind: "ORDER_CREDIT" },
  });
  assert.notEqual(original.reversedAt, null);
  const statement = await rewards.rewardStatement(id("customer"));
  assert.equal(statement.balanceCents, 0);
  assert.equal(statement.entries.length, 2);
});

test("the sweep finds a refunded order that still holds credit", async () => {
  const recovery = await import("../../lib/recovery");

  // A refund written by a future route that forgets to return the credit.
  await prisma.rewardEntry.create({ data: {
    userId: id("customer"), bookingId: id("booking"), kind: "ORDER_CREDIT",
    amountCents: 400, reference: `${id("booking")}:reward:stray`,
    detail: "Credit a refund path forgot", expiresAt: new Date(Date.now() + 86_400_000),
  } });
  assert.equal(await rewards.rewardBalanceCents(id("customer")), 400);

  assert.equal(await recovery.reconcileRefundedRewards(), 400);
  assert.equal(await rewards.rewardBalanceCents(id("customer")), 0);

  // And finding nothing is the expected result on the next pass.
  assert.equal(await recovery.reconcileRefundedRewards(), 0);
});
