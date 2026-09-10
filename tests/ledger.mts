import assert from "node:assert/strict";
import test from "node:test";

// Isolated: no database, no provider. Proves that money is accounted for in
// integer minor units, that a settled booking balances to zero, that posting
// twice does not double count, and that a refund reverses exactly what was
// posted rather than inventing a correction.
Object.assign(process.env, { NODE_ENV: "test", NOWWW_DRIVER_KEEP_RATE: "0.8" });

type Row = Record<string, unknown>;

let bookingRow: Row;
let lines: Row[];
let entries: Row[];

function reset(overrides: Row = {}) {
  bookingRow = {
    id: "order", total: 129.99, totalCents: 12999, currency: "zar",
    vendorId: "store", ...overrides,
  };
  lines = [];
  entries = [];
}
reset();

Object.assign(globalThis, {
  prisma: {
    booking: {
      findUnique: async () => ({ ...structuredClone(bookingRow), orderLines: structuredClone(lines) }),
    },
    ledgerEntry: {
      createMany: async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
        let count = 0;
        for (const row of data) {
          const clash = entries.some((e) => e.reference === row.reference);
          if (clash) {
            if (skipDuplicates) continue;
            throw new Error("Unique constraint failed on reference");
          }
          entries.push({ ...row });
          count++;
        }
        return { count };
      },
      findMany: async ({ where, select }: { where?: Row; select?: Row } = {}) => {
        void select;
        let rows = entries;
        const reference = where?.reference as { not?: { endsWith?: string } } | undefined;
        const suffix = reference?.not?.endsWith;
        if (suffix) rows = rows.filter((e) => !String(e.reference).endsWith(suffix));
        return structuredClone(rows);
      },
    },
  },
});

const ledger = await import("../lib/ledger");

const balance = () => entries.reduce((sum, e) => sum + Number(e.amountCents), 0);
const byRef = (suffix: string) => entries.find((e) => String(e.reference).endsWith(suffix));

function addLine(unitCents: number, quantity: number) {
  lines.push({ lineTotalCents: unitCents * quantity });
}

test("a delivery settles into customer, merchant and held transport, and balances", async () => {
  reset();
  addLine(5000, 2); // R100.00 of goods
  const written = await ledger.postSettlement("order");
  assert.equal(written, 3);
  assert.equal(byRef(":charge")!.amountCents, 12999);
  assert.equal(byRef(":merchandise")!.amountCents, -10000);
  assert.equal(byRef(":transport-hold")!.amountCents, -2999);
  assert.equal(byRef(":merchandise")!.vendorId, "store");
  assert.equal(balance(), 0, "a settled booking must account for every cent");
});

test("settling twice does not double count", async () => {
  reset();
  addLine(5000, 2);
  await ledger.postSettlement("order");
  const again = await ledger.postSettlement("order");
  assert.equal(again, 0);
  assert.equal(entries.length, 3);
  assert.equal(balance(), 0);
});

test("a ride has no goods, so the whole fare is held transport", async () => {
  reset({ totalCents: 8500, total: 85 });
  await ledger.postSettlement("order");
  assert.equal(byRef(":merchandise"), undefined, "a zero line is not written");
  assert.equal(byRef(":transport-hold")!.amountCents, -8500);
  assert.equal(balance(), 0);
});

test("a collection order is entirely merchant value", async () => {
  reset({ totalCents: 22000, total: 220 });
  addLine(11000, 2);
  await ledger.postSettlement("order");
  assert.equal(byRef(":merchandise")!.amountCents, -22000);
  assert.equal(byRef(":transport-hold"), undefined);
  assert.equal(balance(), 0);
});

test("completion releases the hold and splits it between driver and platform", async () => {
  reset();
  addLine(5000, 2);
  await ledger.postSettlement("order");
  const written = await ledger.postCompletion("order", "general");
  assert.equal(written, 3);
  assert.equal(byRef(":transport-release")!.amountCents, 2999);
  assert.equal(byRef(":driver-earning")!.amountCents, -2399); // 80% of 2999
  assert.equal(byRef(":driver-earning")!.driverId, "general");
  assert.equal(byRef(":platform-fee")!.amountCents, -600);
  assert.equal(balance(), 0, "the split must not create or destroy value");
});

test("the driver share is recorded with the rate that produced it", async () => {
  reset();
  await ledger.postSettlement("order");
  await ledger.postCompletion("order", "general");
  assert.match(String(byRef(":driver-earning")!.detail), /80\.0%/);
});

test("completing twice does not pay the driver twice", async () => {
  reset();
  addLine(5000, 2);
  await ledger.postSettlement("order");
  await ledger.postCompletion("order", "general");
  const again = await ledger.postCompletion("order", "general");
  assert.equal(again, 0);
  assert.equal(entries.filter((e) => e.entryType === "DRIVER_EARNING").length, 1);
  assert.equal(balance(), 0);
});

test("a collection completion keeps the transport component as platform revenue", async () => {
  reset({ totalCents: 12000, total: 120 });
  addLine(10000, 1);
  await ledger.postSettlement("order");
  await ledger.postCompletion("order", null);
  assert.equal(byRef(":driver-earning"), undefined, "no driver, no driver entry");
  assert.equal(byRef(":platform-fee")!.amountCents, -2000);
  assert.equal(balance(), 0);
});

test("a full refund reverses every entry and nets the booking to zero", async () => {
  reset();
  addLine(5000, 2);
  await ledger.postSettlement("order");
  await ledger.postCompletion("order", "general");
  const posted = entries.length;

  const reversed = await ledger.postFullRefundReversal("order", "Customer refunded");
  assert.equal(reversed, posted, "every entry is reversed, not just the charge");
  assert.equal(balance(), 0);

  const refundOfCharge = entries.find((e) => e.reference === "order:charge:reversal");
  assert.equal(refundOfCharge!.entryType, "REFUND");
  assert.equal(refundOfCharge!.amountCents, -12999);
  const merchantReversal = entries.find((e) => e.reference === "order:merchandise:reversal");
  assert.equal(merchantReversal!.entryType, "ADJUSTMENT");
  assert.equal(merchantReversal!.amountCents, 10000);
});

test("reversing twice is a no-op", async () => {
  reset();
  await ledger.postSettlement("order");
  await ledger.postFullRefundReversal("order");
  const before = entries.length;
  await ledger.postFullRefundReversal("order");
  assert.equal(entries.length, before);
});

test("order value comes from the line snapshot, not from a live product price", async () => {
  reset();
  addLine(5000, 2);
  const money = await ledger.resolveBookingMoney("order");
  assert.equal(money!.merchandiseCents, 10000);
  assert.equal(money!.transportCents, 2999);
  // The catalogue changing later cannot move an already-posted amount.
  lines[0].lineTotalCents = 99999;
  await ledger.postSettlement("order");
  assert.equal(byRef(":merchandise")!.amountCents, -12999, "clamped to what was actually charged");
});

test("goods can never exceed what the customer paid", async () => {
  reset({ totalCents: 5000, total: 50 });
  addLine(9000, 1);
  const money = await ledger.resolveBookingMoney("order");
  assert.equal(money!.merchandiseCents, 5000);
  assert.equal(money!.transportCents, 0, "a negative transport fee is never invented");
});

test("a booking written before minor units existed falls back to the float", async () => {
  reset({ totalCents: null, total: 129.99 });
  const money = await ledger.resolveBookingMoney("order");
  assert.equal(money!.totalCents, 12999);
});

test("an out-of-range driver rate falls back to the documented default", () => {
  const original = process.env.NOWWW_DRIVER_KEEP_RATE;
  for (const bad of ["-1", "2", "not-a-number"]) {
    process.env.NOWWW_DRIVER_KEEP_RATE = bad;
    assert.equal(ledger.driverKeepRate(), 0.8);
  }
  process.env.NOWWW_DRIVER_KEEP_RATE = original;
});

test("the driver share never exceeds the fee it comes from", () => {
  assert.equal(ledger.driverShareCents(1000, 1), 1000);
  assert.equal(ledger.driverShareCents(1000, 0), 0);
  assert.equal(ledger.driverShareCents(0, 0.8), 0);
});
