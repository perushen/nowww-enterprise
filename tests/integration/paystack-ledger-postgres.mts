import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { PaystackTransaction, PaystackRefund } from "../../lib/paystack";

// Real PostgreSQL concurrency, synthetic actors and a deterministic provider.
// This is not external Paystack, staging, signed delivery or operational proof.
const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a disposable local database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be nowww_ci");
Object.assign(process.env, { PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "sk_test_isolated_pg", PAYSTACK_LIVE_ENABLED: "false" });
const { prisma } = await import("../../lib/prisma");
const payments = await import("../../lib/paystack-payments");
const { markBookingPaid } = await import("../../lib/payments");
const ledger = await import("../../lib/ledger");
const transactions = new Map<string, PaystackTransaction>();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
  assert.equal(url.origin, "https://api.paystack.co", "No unrelated network request is permitted");
  assert.ok(url.pathname.startsWith("/transaction/verify/"), "Only synthetic verification is expected");
  const record = transactions.get(decodeURIComponent(url.pathname.replace("/transaction/verify/", "")));
  assert.ok(record, "Unknown synthetic transaction");
  return Response.json({ status: true, data: record });
};
after(async () => { globalThis.fetch = realFetch; await prisma.$disconnect(); });

async function fixture(run: (value: { bookingId: string; userId: string; attempt: Awaited<ReturnType<typeof prisma.paystackAttempt.create>>; refund: PaystackRefund }) => Promise<void>) {
  const id = randomUUID(), transactionId = String(Math.floor(Math.random() * 1e12) + 1);
  const customer = await prisma.user.create({ data: { email: `${id}@example.invalid`, phone: `pg-${id}`, name: "Isolated payment fixture" } });
  let bookingId = "";
  try {
    const booking = await prisma.booking.create({ data: {
      userId: customer.id, type: "GROCERY", total: 170, totalCents: 17000, creditAppliedCents: 0,
      paymentProvider: "paystack", paymentStatus: "PAID", status: "CANCELLED", dispatchReady: false,
      orderLines: { create: { nameSnapshot: "Synthetic groceries", unitCents: 17000, quantity: 1, lineTotalCents: 17000 } },
    } });
    bookingId = booking.id;
    const reference = payments.paystackReference(booking.id, "test");
    const attempt = await prisma.paystackAttempt.create({ data: { bookingId: booking.id, reference, amountCents: 12500, mode: "test", currency: "ZAR", status: "PAID", transactionId } });
    transactions.set(reference, { id: transactionId, reference, status: "success", amount: 12500, currency: "ZAR", domain: "test", metadata: { bookingId: booking.id, userId: customer.id } });
    const refund: PaystackRefund = { id: transactionId + "1", transaction: transactionId, status: "processed", amount: 12500, currency: "ZAR", domain: "test" };
    await run({ bookingId: booking.id, userId: customer.id, attempt, refund });
  } finally {
    if (bookingId) {
      transactions.delete(payments.paystackReference(bookingId, "test"));
      await prisma.paymentEvent.deleteMany({ where: { bookingId } });
      await prisma.ledgerEntry.deleteMany({ where: { bookingId } });
      await prisma.bookingEvent.deleteMany({ where: { bookingId } });
      await prisma.orderLine.deleteMany({ where: { bookingId } });
      await prisma.paystackAttempt.deleteMany({ where: { bookingId } });
      await prisma.booking.delete({ where: { id: bookingId } });
    }
    await prisma.user.delete({ where: { id: customer.id } });
  }
}

async function assertFullyReversed(bookingId: string) {
  const rows = await prisma.ledgerEntry.findMany({ where: { bookingId } });
  assert.ok(rows.length > 0, "A zero balance from an empty ledger is not accounting evidence");
  assert.equal(new Set(rows.map(row => row.reference)).size, rows.length);
  assert.equal(rows.find(row => row.reference === `${bookingId}:charge`)?.amountCents, 12500);
  assert.equal(rows.find(row => row.reference === `${bookingId}:reward-credit`)?.amountCents, 4500);
  for (const row of rows.filter(row => !row.reference.endsWith(":reversal"))) {
    assert.equal(rows.find(other => other.reference === `${row.reference}:reversal`)?.amountCents, -row.amountCents);
  }
  for (const account of ["CUSTOMER", "MERCHANT", "DRIVER", "PLATFORM"]) {
    assert.equal(rows.filter(row => row.account === account).reduce((sum, row) => sum + row.amountCents, 0), 0);
  }
}

test("a PAID-write crash before ledger posting is repaired by payment replay with the immutable charged amount", async () => fixture(async f => {
  assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: f.bookingId } }), 0);
  await markBookingPaid({ bookingId: f.bookingId, mode: "paystack", provider: "paystack" });
  await markBookingPaid({ bookingId: f.bookingId, mode: "paystack", provider: "paystack" });
  const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: f.bookingId } });
  assert.equal(entries.find(row => row.reference === `${f.bookingId}:charge`)?.amountCents, 12500);
  assert.equal(entries.find(row => row.reference === `${f.bookingId}:reward-credit`)?.amountCents, 4500);
  assert.equal(entries.length, 3);
  assert.equal(await ledger.bookingLedgerBalance(f.bookingId), 0);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).status, "CANCELLED");
}));

test("refund processed before settlement posting creates and reverses the original accounting once", async () => fixture(async f => {
  await payments.reconcilePaystackRefund(f.attempt, f.refund);
  await payments.reconcilePaystackRefund(f.attempt, f.refund);
  await ledger.postSettlement(f.bookingId);
  await assertFullyReversed(f.bookingId);
  const confirmation = await payments.confirmPaystackPayment(f.attempt.reference);
  assert.equal(confirmation.paymentStatus, "refunded");
}));

test("concurrent settlement, processed refund and confirmation replays keep every account reversed", async () => fixture(async f => {
  // Keep the order payable/uncancelled so confirmations do not initiate a new
  // provider refund. One synthetic processed refund races the local writers.
  await prisma.booking.update({ where: { id: f.bookingId }, data: { status: "PENDING", creditAppliedCents: 4500 } });
  const observations = await Promise.allSettled([
    ...Array.from({ length: 6 }, () => ledger.postSettlement(f.bookingId)),
    ...Array.from({ length: 6 }, () => payments.reconcilePaystackRefund(f.attempt, f.refund)),
    ...Array.from({ length: 6 }, () => payments.confirmPaystackPayment(f.attempt.reference)),
  ]);
  for (const observation of observations) {
    if (observation.status === "rejected") {
      assert.match(String(observation.reason), /refund.*(reconciliation|persist|record|retry|confirm)|reconciliation.*refund/i,
        "Only the explicitly retryable in-flight refund proof window may refuse observation");
    }
  }
  // Once refund persistence is complete, every replay must converge to the
  // processed proof and the same reversed ledger without provider refund POST.
  for (let i = 0; i < 3; i++) assert.equal((await payments.confirmPaystackPayment(f.attempt.reference)).paymentStatus, "refunded");
  await assertFullyReversed(f.bookingId);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentStatus, "REFUNDED");
  assert.equal(await prisma.paymentEvent.count({ where: { bookingId: f.bookingId, providerEventId: `paystack:refund:${f.refund.id}`, status: "PROCESSED" } }), 1);
}));

test("concurrent verified-charge receipts retain one bound processed event on real PostgreSQL", async () => fixture(async f => {
  await prisma.booking.update({ where: { id: f.bookingId }, data: { status: "PENDING", creditAppliedCents: 4500 } });
  await Promise.all(Array.from({ length: 12 }, () => payments.confirmPaystackPayment(f.attempt.reference)));
  const records = await prisma.paymentEvent.findMany({ where: { providerEventId: `paystack:charge:${f.attempt.reference}` } });
  assert.equal(records.length, 1);
  assert.equal(records[0].bookingId, f.bookingId); assert.equal(records[0].provider, "paystack");
  assert.equal(records[0].status, "PROCESSED"); assert.equal(records[0].amountCents, 12500);
  assert.equal(await ledger.bookingLedgerBalance(f.bookingId), 0);
}));

test("an existing receipt bound to another booking is refused without overwriting its accounting proof", async () => fixture(async f => {
  const foreign = await prisma.booking.create({ data: { userId: f.userId, type: "GROCERY", total: 1, totalCents: 100 } });
  const reference = `paystack:charge:${f.attempt.reference}`;
  try {
    await prisma.booking.update({ where: { id: f.bookingId }, data: { status: "PENDING", creditAppliedCents: 4500 } });
    await prisma.paymentEvent.create({ data: { provider: "paystack", providerEventId: reference, type: "charge.success", bookingId: foreign.id,
      amountCents: 12500, currency: "zar", paymentIntentId: f.attempt.transactionId, status: "PROCESSED" } });
    await assert.rejects(payments.confirmPaystackPayment(f.attempt.reference), /binding requires reconciliation/);
    const receipt = await prisma.paymentEvent.findUniqueOrThrow({ where: { providerEventId: reference } });
    assert.equal(receipt.bookingId, foreign.id); assert.equal(receipt.status, "PROCESSED");
    assert.equal(receipt.amountCents, 12500);
  } finally {
    await prisma.paymentEvent.deleteMany({ where: { bookingId: foreign.id } });
    await prisma.booking.delete({ where: { id: foreign.id } });
  }
}));
