import assert from "node:assert/strict";
import test from "node:test";

/**
 * Recording that money left.
 *
 * The arithmetic -- what is owed, what refunds take back off, what a payout
 * reduces -- is a database query, so stubbing it would test the stub. That lives
 * in scripts/verify-database.mts against a real PostgreSQL. What is checked here
 * is the part that is pure: the refusals, and the idempotency that stops an
 * operator paying a merchant down twice by submitting the same bank reference
 * after a timeout.
 */
Object.assign(process.env, { NODE_ENV: "test" });

const rows: Array<Record<string, unknown>> = [];
let byReference: Record<string, unknown> | null = null;

Object.assign(globalThis, {
  prisma: {
    payout: {
      findUnique: async ({ where }: { where: { reference: string } }) =>
        rows.find((r) => r.reference === where.reference) ?? byReference,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        rows.push(data);
        return data;
      },
      updateMany: async () => ({ count: 1 }),
    },
  },
});

const { recordPayout, PayoutError } = await import("../lib/payouts.js");

const valid = {
  recipient: "MERCHANT" as const,
  vendorId: "vendor_1",
  amountCents: 30_000,
  reference: "EFT-001",
  recordedById: "operator_1",
};

test("a payout must be a whole number of cents above zero", async () => {
  // Money is cents or it is refused, never rounded: the same rule the rest of
  // the platform applies to a price.
  for (const amountCents of [0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(
      () => recordPayout({ ...valid, amountCents, reference: `x-${amountCents}` }),
      (err: Error) => err.name === "PayoutError",
      `accepted ${amountCents}`,
    );
  }
});

test("a payout names who it went to", async () => {
  await assert.rejects(
    () => recordPayout({ ...valid, vendorId: undefined, reference: "no-vendor" }),
    (err: Error) => /merchant/i.test(err.message),
  );
  await assert.rejects(
    () => recordPayout({ recipient: "DRIVER", amountCents: 100, reference: "no-driver", recordedById: "op" }),
    (err: Error) => /General/i.test(err.message),
  );
});

test("a payout carries the bank reference it was made under", async () => {
  // Without it there is no idempotency key and no way to reconcile against a
  // statement, which is the only evidence the money actually moved.
  for (const reference of ["", "   "]) {
    await assert.rejects(() => recordPayout({ ...valid, reference }), (err: Error) => err instanceof PayoutError);
  }
});

test("a payout records who entered it, because it is a claim", async () => {
  await assert.rejects(
    () => recordPayout({ ...valid, recordedById: "", reference: "no-operator" }),
    (err: Error) => /who entered it/i.test(err.message),
  );
});

test("the same bank reference twice does not pay a merchant down twice", async () => {
  rows.length = 0;
  byReference = null;
  const first = await recordPayout({ ...valid, reference: "EFT-IDEMPOTENT" });
  assert.equal(rows.length, 1);

  // An operator whose first submission timed out presses the button again.
  const second = await recordPayout({ ...valid, reference: "EFT-IDEMPOTENT" });
  assert.equal(rows.length, 1, "a second submission wrote a second payout");
  assert.equal((second as { reference: string }).reference, (first as { reference: string }).reference);
});

test("the reference is trimmed, so trailing whitespace is not a second payout", async () => {
  rows.length = 0;
  await recordPayout({ ...valid, reference: "EFT-TRIM" });
  await recordPayout({ ...valid, reference: "  EFT-TRIM  " });
  assert.equal(rows.length, 1, "whitespace created a duplicate payout");
});

test("a merchant payout never carries a driver, and the reverse", async () => {
  rows.length = 0;
  await recordPayout({ ...valid, reference: "EFT-M", driverId: "driver_should_be_dropped" });
  assert.equal(rows[0].driverId, null);
  assert.equal(rows[0].vendorId, "vendor_1");

  await recordPayout({
    recipient: "DRIVER", driverId: "driver_1", vendorId: "vendor_should_be_dropped",
    amountCents: 5_000, reference: "EFT-D", recordedById: "operator_1",
  });
  assert.equal(rows[1].vendorId, null);
  assert.equal(rows[1].driverId, "driver_1");
});

test("a payout defaults to rands and to now, but takes both", async () => {
  rows.length = 0;
  await recordPayout({ ...valid, reference: "EFT-DEFAULT" });
  assert.equal(rows[0].currency, "zar");
  assert.ok(rows[0].paidAt instanceof Date);

  const when = new Date("2026-09-01T00:00:00.000Z");
  await recordPayout({ ...valid, reference: "EFT-BACKDATED", paidAt: when, currency: "usd" });
  assert.equal(rows[1].paidAt, when);
  assert.equal(rows[1].currency, "usd");
});
