import assert from "node:assert/strict";
import test from "node:test";

/**
 * Applying reward credit under concurrency, without a database.
 *
 * The defect this guards: a double-tapped "apply credit" made both requests
 * reserve, one lost the update to the order, and its clean-up released EVERY
 * reservation on the order -- the winner's included. The order kept its
 * discount while nothing was reserved to pay for it, so paying the order spent
 * no credit at all. Applying, removing and applying again did the same thing
 * deterministically: the second reservation collided with the voided rows of
 * the first, wrote nothing, and still reported success.
 *
 * The invariant every test checks: for an order, the RESERVED + POSTED
 * redemption entries add up to exactly the credit applied to it.
 *
 * The fake client models what matters about Postgres here: a transaction is
 * atomic (one at a time, and everything it wrote is undone when it throws), and
 * the redemption reference is unique.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  NOWWW_REWARDS_ENABLED: "true",
  NOWWW_REWARDS_MAX_REDEEM_PERCENT: "50",
});
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Row = Record<string, unknown>;
type State = { bookings: Row[]; entries: Row[]; events: Row[] };

let state: State;
let seq = 0;
/** Every call, in order, tagged with whether it ran inside a transaction. */
let calls: Array<{ model: string; op: string; inTx: boolean; args: Row }>;
/** Make the next N transactions fail as Postgres does when two collide. */
let conflictsToRaise = 0;
let conflictShape: "statement" | "commit" = "statement";
let transactionsStarted = 0;

function reset() {
  seq = 0;
  calls = [];
  conflictsToRaise = 0;
  conflictShape = "statement";
  transactionsStarted = 0;
  state = {
    bookings: [{
      id: "order", userId: "customer", status: "PENDING", paymentStatus: "UNPAID",
      total: 200, totalCents: 20_000, creditAppliedCents: 0, stripeSessionId: null,
      paymentProvider: null, vendorId: "store", vendor: { proposalOnly: false, businessName: "Store" },
    }],
    entries: [{
      id: "lot1", userId: "customer", amountCents: 10_000, kind: "OPERATOR_GRANT", status: "POSTED",
      lotId:null,currency:"zar",reference:"grant-1",expiresAt:null,createdAt:new Date(),bookingId:null,referralId:null,
      detail:{awardProof:{version:"reward-award-v1",source:"OPERATOR_AUTHORIZED",actor:"fixture@example.invalid",userId:"customer",amountCents:10000,kind:"OPERATOR_GRANT",reference:"grant-1",bookingId:null}},
    }],
    events: [],
  };
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR") return (value as Row[]).some((clause) => matches(row, clause));
    if (value === null) return row[key] === null || row[key] === undefined;
    if (value instanceof Date) return (row[key] as Date)?.getTime?.() === value.getTime();
    if (value && typeof value === "object") {
      const op = value as Row;
      if ("in" in op) return (op.in as unknown[]).includes(row[key]);
      const actual = row[key];
      if ("gt" in op) return typeof actual === "number" ? actual > (op.gt as number) : Boolean(actual) && (actual as Date).getTime() > (op.gt as Date).getTime();
      if ("lt" in op) return typeof actual === "number" ? actual < (op.lt as number) : Boolean(actual) && (actual as Date).getTime() < (op.lt as Date).getTime();
      return true;
    }
    return row[key] === value;
  });
}

function client(inTx: boolean) {
  const log = (model: string, op: string, args: Row) => calls.push({ model, op, inTx, args });
  return {
    booking: {
      findUnique: async (args: { where: Row }) => {
        log("booking", "findUnique", args);
        const row = state.bookings.find((b) => b.id === args.where.id);
        return row ? structuredClone(row) : null;
      },
      updateMany: async (args: { where: Row; data: Row }) => {
        log("booking", "updateMany", args);
        const hit = state.bookings.filter((b) => matches(b, args.where));
        hit.forEach((b) => Object.assign(b, args.data));
        return { count: hit.length };
      },
    },
    rewardEntry: {
      findMany: async (args: { where: Row }) => {
        log("rewardEntry", "findMany", args);
        return state.entries.filter((e) => matches(e, args.where)).map((e) => ({ ...e }));
      },
      createMany: async (args: { data: Row[]; skipDuplicates?: boolean }) => {
        log("rewardEntry", "createMany", args);
        let count = 0;
        for (const data of args.data) {
          // The unique index on reference, as Postgres enforces it.
          if (state.entries.some((e) => e.reference === data.reference)) {
            if (args.skipDuplicates) continue;
            throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
          }
          state.entries.push({ id: `re${(seq += 1)}`, createdAt: new Date(), expiresAt: null, ...data });
          count++;
        }
        return { count };
      },
      updateMany: async (args: { where: Row; data: Row }) => {
        log("rewardEntry", "updateMany", args);
        const hit = state.entries.filter((e) => matches(e, args.where));
        hit.forEach((e) => Object.assign(e, args.data));
        return { count: hit.length };
      },
    },
    bookingEvent: {
      create: async (args: { data: Row }) => { state.events.push(args.data); return args.data; },
    },
  };
}

/** One transaction at a time, undone in full when it throws. */
let queue: Promise<unknown> = Promise.resolve();
async function $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    transactionsStarted++;
    const before = structuredClone(state);
    try {
      const result = await fn(client(true));
      if (conflictsToRaise > 0) {
        conflictsToRaise--;
        throw conflictShape === "commit"
          // What a failure at COMMIT looks like from @prisma/adapter-pg.
          ? Object.assign(new Error("TransactionWriteConflict"), {
              name: "DriverAdapterError",
              cause: { originalCode: "40001", originalMessage: "could not serialize access", kind: "TransactionWriteConflict" },
            })
          // What a failure on a statement inside the transaction looks like.
          : Object.assign(new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction"), {
              code: "P2034",
              meta: { driverAdapterError: { name: "DriverAdapterError", cause: { originalCode: "40001", kind: "TransactionWriteConflict" } } },
            });
      }
      return result;
    } catch (err) {
      state = before;
      throw err;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

Object.assign(globalThis, { prisma: { ...client(false), $transaction } });

const redemption = await import("../lib/rewards/redemption");
const ledger = await import("../lib/rewards/ledger");

function liveReservedCents(bookingId: string) {
  return 0 - state.entries
    .filter((e) => e.bookingId === bookingId && e.kind === "REDEMPTION" && ["RESERVED", "POSTED"].includes(String(e.status)))
    .reduce((sum, e) => sum + (e.amountCents as number), 0);
}
const order = () => state.bookings[0];
const apply = (cents = 5000) => redemption.applyCreditToBooking({ bookingId: "order", userId: "customer", requestedCents: cents });

test("the order's credit is written inside the reservation's transaction", async () => {
  reset();
  const outcome = await apply();
  assert.equal(outcome.ok, true);

  const claim = calls.find((c) => c.model === "booking" && c.op === "updateMany");
  assert.ok(claim, "the order was updated");
  assert.equal(claim.inTx, true, "creditAppliedCents is set in the same transaction as the reservation");
  const created = calls.findIndex((c) => c.op === "createMany");
  assert.ok(created >= 0 && created < calls.indexOf(claim), "after the entries it relies on are written");
  assert.equal(order().creditAppliedCents, 5000);
  assert.equal(liveReservedCents("order"), 5000);
});

test("a double-tapped apply gives one discount, fully reserved, and voids nothing", async () => {
  reset();
  const [a, b] = await Promise.all([apply(), apply()]);
  const oks = [a, b].filter((r) => r.ok).length;
  assert.equal(oks, 1, "one request applies the credit");
  const loser = (a.ok ? b : a) as { ok: false; status: number; reason: string };
  assert.equal(loser.status, 409);

  assert.equal(order().creditAppliedCents, 5000);
  assert.equal(liveReservedCents("order"), 5000, "the winner's reservation survives the loser");
  assert.equal(
    calls.filter((c) => c.model === "rewardEntry" && c.op === "updateMany").length, 0,
    "the losing request does not release every reservation on the order",
  );
});

test("five concurrent applies still leave exactly one funded discount", async () => {
  reset();
  const results = await Promise.all([apply(), apply(), apply(), apply(), apply()]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.ok(results.every((r) => r.ok || r.status === 409));
  assert.equal(order().creditAppliedCents, liveReservedCents("order"));
});

test("an order that changed before the claim reserves nothing", async () => {
  reset();
  // Checkout opened between the read and the claim: the claim matches nothing.
  const findUnique = (globalThis as unknown as { prisma: { booking: { findUnique: (a: unknown) => Promise<Row | null> } } }).prisma.booking;
  const original = findUnique.findUnique;
  findUnique.findUnique = async (args) => {
    const row = await original(args);
    state.bookings[0].stripeSessionId = "cs_opened_meanwhile";
    return row;
  };
  try {
    const outcome = await apply();
    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.equal(outcome.status, 409);
      assert.match(outcome.reason, /changed/);
    }
  } finally {
    findUnique.findUnique = original;
  }
  assert.equal(order().creditAppliedCents, 0);
  assert.equal(liveReservedCents("order"), 0, "the entries were rolled back with the claim");
  assert.equal(state.entries.filter((e) => e.kind === "REDEMPTION").length, 0);
});

test("credit applied, taken off and applied again is reserved again", async () => {
  reset();
  assert.equal((await apply()).ok, true);
  assert.equal((await redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" })).ok, true);
  assert.equal(liveReservedCents("order"), 0);

  const again = await apply(4000);
  assert.equal(again.ok, true);
  assert.equal(order().creditAppliedCents, 4000);
  assert.equal(liveReservedCents("order"), 4000, "a reservation behind the second discount, not just the first's voided rows");
  assert.equal((await ledger.rewardBalance("customer")).availableCents, 6000);
});

test("taking credit off clears the order and its reservation in one transaction", async () => {
  reset();
  await apply();
  calls = [];
  assert.equal((await redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" })).ok, true);
  const clear = calls.find((c) => c.model === "booking" && c.op === "updateMany")!;
  const release = calls.find((c) => c.model === "rewardEntry" && c.op === "updateMany")!;
  assert.equal(clear.inTx, true);
  assert.equal(release.inTx, true);
  assert.equal(order().creditAppliedCents, 0);
  assert.equal(liveReservedCents("order"), 0);
});

test("toggling credit on and off concurrently never leaves an unfunded discount", async () => {
  reset();
  await apply();
  for (let round = 0; round < 5; round++) {
    await Promise.all([
      redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" }),
      apply(3000 + round * 100),
      apply(3000 + round * 100),
      redemption.removeCreditFromBooking({ bookingId: "order", userId: "customer" }),
    ]);
    assert.equal(liveReservedCents("order"), order().creditAppliedCents, `round ${round}`);
  }
});

test("a serialization failure is retried, not surfaced", async () => {
  reset();
  conflictsToRaise = 2;
  const outcome = await apply();
  assert.equal(outcome.ok, true);
  assert.equal(transactionsStarted, 3, "two collisions, then through");
  assert.equal(order().creditAppliedCents, 5000);
  assert.equal(liveReservedCents("order"), 5000);
});

test("a conflict reported at commit is retried the same way", async () => {
  reset();
  conflictsToRaise = 1;
  conflictShape = "commit";
  const outcome = await apply();
  assert.equal(outcome.ok, true);
  assert.equal(liveReservedCents("order"), 5000);
});

test("when collisions persist the customer is told to try again, and nothing is half-applied", async () => {
  reset();
  conflictsToRaise = 1_000;
  const outcome = await apply();
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.status, 409);
    assert.match(outcome.reason, /try again/i);
  }
  assert.ok(transactionsStarted > 1 && transactionsStarted <= 5, `bounded retries (${transactionsStarted})`);
  assert.equal(order().creditAppliedCents, 0);
  assert.equal(liveReservedCents("order"), 0);
});

test("a failure that is not a collision is not retried", async () => {
  reset();
  const prisma = (globalThis as unknown as { prisma: { $transaction: unknown } }).prisma;
  const realTransaction = prisma.$transaction;
  prisma.$transaction = async () => {
    transactionsStarted++;
    throw Object.assign(new Error("connection refused"), { code: "P1001" });
  };
  try {
    await assert.rejects(apply(), /connection refused/);
    assert.equal(transactionsStarted, 1);
  } finally {
    prisma.$transaction = realTransaction;
  }
});

test("isSerializationFailure recognises both shapes and nothing else", () => {
  assert.equal(ledger.isSerializationFailure({ code: "P2034" }), true);
  assert.equal(ledger.isSerializationFailure({ name: "DriverAdapterError", cause: { originalCode: "40001" } }), true);
  assert.equal(ledger.isSerializationFailure({ meta: { driverAdapterError: { cause: { originalCode: "40P01" } } } }), true);
  assert.equal(ledger.isSerializationFailure({ code: "P2002" }), false);
  assert.equal(ledger.isSerializationFailure(new Error("x")), false);
  assert.equal(ledger.isSerializationFailure(null), false);
});
