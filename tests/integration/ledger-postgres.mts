import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Intentionally fail, rather than silently skip, when the dedicated database
// is absent. Never point this suite at a staging or production database.
const databaseUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated integration database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname), "Only a local disposable database is allowed");
assert.equal(databaseUrl.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
process.env.NOWWW_DRIVER_KEEP_RATE = "0.8";

const { prisma } = await import("../../lib/prisma");
const ledger = await import("../../lib/ledger");
const fixtureId = randomUUID();
const bookingIds: string[] = [];

before(async () => {
  await prisma.user.create({ data: {
    id: fixtureId, name: "CI customer", email: `${fixtureId}@example.invalid`, phone: `ci-${fixtureId}`,
  } });
});

after(async () => {
  try {
    await prisma.booking.deleteMany({ where: { id: { in: bookingIds }, userId: fixtureId } });
    await prisma.user.deleteMany({ where: { id: fixtureId } });
  } finally {
    await prisma.$disconnect();
  }
});

async function booking() {
  const row = await prisma.booking.create({ data: {
    userId: fixtureId, type: "GROCERY", total: 129.99, totalCents: 12999,
    orderLines: { create: { nameSnapshot: "Confirmed basket", unitCents: 10000, quantity: 1, lineTotalCents: 10000 } },
  } });
  bookingIds.push(row.id);
  return row;
}

test("concurrent settlement, completion, and refund retries retain one balanced set of entries", async () => {
  const row = await booking();
  await prisma.booking.update({ where: { id: row.id }, data: { paymentStatus: "PAID" } });
  const settled = await Promise.all(Array.from({ length: 12 }, () => ledger.postSettlement(row.id)));
  assert.equal(settled.reduce((a, b) => a + b, 0), 3);
  assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: row.id } }), 3);
  assert.equal(await ledger.bookingLedgerBalance(row.id), 0);

  const completed = await Promise.all(Array.from({ length: 12 }, () => ledger.postCompletion(row.id, "ci-driver")));
  assert.equal(completed.reduce((a, b) => a + b, 0), 3);
  assert.equal(await ledger.bookingLedgerBalance(row.id), 0);
  const earning = await prisma.ledgerEntry.findUniqueOrThrow({ where: { reference: `${row.id}:driver-earning` } });
  assert.equal(earning.amountCents, -2399);

  const refunded = await Promise.all(Array.from({ length: 12 }, () => ledger.postFullRefundReversal(row.id)));
  assert.equal(refunded.reduce((a, b) => a + b, 0), 6);
  const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: row.id } });
  assert.equal(entries.length, 12);
  assert.equal(new Set(entries.map((entry) => entry.reference)).size, 12);
  for (const account of ["CUSTOMER", "MERCHANT", "DRIVER", "PLATFORM"]) {
    assert.equal(entries.filter((entry) => entry.account === account).reduce((sum, entry) => sum + entry.amountCents, 0), 0);
  }
});

test("Postgres rolls back booking and ledger writes together on a failed transaction", async () => {
  const row = await booking();
  await assert.rejects(prisma.$transaction(async (tx) => {
    await tx.booking.update({ where: { id: row.id }, data: { paymentStatus: "PAID" } });
    await tx.ledgerEntry.create({ data: {
      bookingId: row.id, entryType: "CHARGE", account: "CUSTOMER", amountCents: row.totalCents!, reference: `${row.id}:rollback`,
    } });
    throw new Error("Injected transaction failure");
  }), /Injected transaction failure/);
  const unchanged = await prisma.booking.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(unchanged.paymentStatus, "UNPAID");
  assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
});
