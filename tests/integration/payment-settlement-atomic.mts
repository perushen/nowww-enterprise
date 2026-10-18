import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
assertIntegrationDatabaseTarget();
const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previousClient = globals.prisma;
globals.prisma = database;
// No worker or provider may be invoked by the real settlement implementation.
const previousFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unexpected outbound transport during settlement integration"); };
const payments = await import("../../lib/payments");
const ledger = await import("../../lib/ledger");
const customerId = randomUUID();
const bookingIds: string[] = [];
const eventIds: string[] = [];
type Failure = "ledger" | "event" | "outbox" | "reward" | "inventory";

before(async () => {
  await database.user.create({ data: { id: customerId, name: "Local settlement fixture", email: `${customerId}@example.invalid`, phone: `ci-${customerId}` } });
  await database.pushDevice.create({ data: { userId: customerId, platform: "ANDROID", token: `ExponentPushToken[${customerId}]` } });
});
after(async () => {
  globals.prisma = database;
  try {
    await database.paymentEvent.deleteMany({ where: { providerEventId: { in: eventIds } } });
    await database.paystackAttempt.deleteMany({ where: { bookingId: { in: bookingIds }, booking: { userId: customerId } } });
    await database.booking.deleteMany({ where: { id: { in: bookingIds }, userId: customerId } });
    await database.user.delete({ where: { id: customerId } });
  } finally {
    globals.prisma = previousClient;
    globalThis.fetch = previousFetch;
    await database.$disconnect();
  }
});

async function fixture(credit = 0) {
  const id = randomUUID();
  const row = await database.booking.create({ data: {
    id, userId: customerId, type: "RIDE", status: "PENDING", paymentStatus: "PENDING",
    total: 100, totalCents: 10000, creditAppliedCents: credit, currency: "zar",
    paymentProvider: "stripe", stripeSessionId: `cs_${id}`, stripePaymentIntentId: `pi_${id}`,
    dispatchReady: false, aiAgentLog: { source: "transport" },
  } });
  bookingIds.push(id);
  if (credit) {
    const lot = await database.rewardEntry.create({ data: { userId: customerId, kind: "WELCOME", amountCents: credit, reason: "Local credit fixture", reference: `lot:${id}` } });
    await database.rewardEntry.create({ data: { userId: customerId, bookingId: id, lotId: lot.id, kind: "REDEMPTION", status: "RESERVED", amountCents: -credit, reason: "Local reserved credit", reference: `reserve:${id}` } });
  }
  return row;
}
function event(row: Awaited<ReturnType<typeof fixture>>, suffix = randomUUID()) {
  const id = `evt_${suffix}`;
  eventIds.push(id);
  return { id, type: "checkout.session.completed", data: { object: {
    id: row.stripeSessionId, payment_intent: row.stripePaymentIntentId,
    status: "complete", payment_status: "paid", amount_total: row.totalCents! - row.creditAppliedCents,
    currency: row.currency, metadata: { bookingId: row.id, userId: row.userId },
  } } } as never;
}
function injectFailure(stage: Failure) {
  const delegate = { ledger: "ledgerEntry", event: "bookingEvent", outbox: "notificationDelivery", reward: "rewardEntry", inventory: "inventoryReservation" }[stage];
  const method = { ledger: "createMany", event: "create", outbox: "createMany", reward: "updateMany", inventory: "updateMany" }[stage];
  globals.prisma = new Proxy(database, { get(target, key) {
    if (key !== "$transaction") return Reflect.get(target, key, target);
    return (work: (tx: Prisma.TransactionClient) => unknown, options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel }) => database.$transaction(async tx => {
      const wrapped = new Proxy(tx, { get(client, name) {
        if (name !== delegate) return Reflect.get(client, name, client);
        return new Proxy(Reflect.get(client, name), { get(model, operation) {
          if (operation === method) return async () => { throw new Error(`Injected ${stage} failure`); };
          return Reflect.get(model, operation, model);
        } });
      } });
      return work(wrapped);
    }, options);
  } });
}
async function notificationsFor(id: string) {
  return database.notification.findMany({ where: { userId: customerId, data: { path: ["bookingId"], equals: id } }, include: { deliveries: true } });
}
async function assertComplete(id: string, credited = false) {
  const row = await database.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(row.paymentStatus, "PAID");
  assert.equal(row.status, "PENDING", "Payment cannot steal dispatch lifecycle");
  assert.equal(row.dispatchReady, false);
  const entries = await database.ledgerEntry.findMany({ where: { bookingId: id } });
  assert.equal(entries.length, credited ? 3 : 2);
  assert.equal(entries.reduce((sum, entry) => sum + entry.amountCents, 0), 0);
  assert.equal(entries.find(entry => entry.entryType === "CHARGE")?.amountCents, credited ? 8000 : 10000);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: id, event: "PAYMENT_CONFIRMED" } }), 1);
  const notices = await notificationsFor(id);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].deliveries.length, 1);
  assert.equal(notices[0].deliveries[0].status, "PENDING");
  if (credited) assert.equal(await database.rewardEntry.count({ where: { bookingId: id, kind: "REDEMPTION", status: "POSTED" } }), 1);
}

for (const stage of ["ledger", "event", "outbox", "reward", "inventory"] as const) {
  test(`actual provider settlement rolls back ${stage} failure, records failure, and repairs on retry`, async () => {
    const row = await fixture(stage === "reward" || stage === "outbox" || stage === "inventory" ? 2000 : 0);
    const delivered = event(row);
    injectFailure(stage);
    try { await assert.rejects(payments.receiveStripeEvent(delivered), new RegExp(`Injected ${stage} failure`)); }
    finally { globals.prisma = database; }
    const unchanged = await database.booking.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(unchanged.paymentStatus, "PENDING");
    assert.equal(unchanged.paidAt, null);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
    assert.equal(await database.bookingEvent.count({ where: { bookingId: row.id } }), 0);
    assert.equal((await notificationsFor(row.id)).length, 0);
    assert.equal((await database.paymentEvent.findUniqueOrThrow({ where: { providerEventId: (delivered as { id: string }).id } })).status, "FAILED");
    if (row.creditAppliedCents) assert.equal(await database.rewardEntry.count({ where: { bookingId: row.id, status: "RESERVED" } }), 1);
    const retry = await payments.receiveStripeEvent(delivered);
    assert.equal(retry.status, "PROCESSED");
    assert.equal(retry.replayed, true);
    await assertComplete(row.id, row.creditAppliedCents > 0);
  });
}

test("concurrent distinct provider events and exact replays retain one complete settlement", async () => {
  const row = await fixture(2000);
  const deliveries = Array.from({ length: 8 }, () => event(row));
  await Promise.all(deliveries.map(delivery => payments.receiveStripeEvent(delivery)));
  await payments.receiveStripeEvent(deliveries[0]);
  await assertComplete(row.id, true);
  assert.equal(await database.paymentEvent.count({ where: { bookingId: row.id, status: "PROCESSED" } }), 8);
});

test("a legacy PAID row missing accounting is repaired once through the actual settlement path", async () => {
  const row = await fixture(2000);
  // Models the previously demonstrated partial commit, rather than proving a
  // manually composed transaction that the application never calls.
  await database.booking.update({ where: { id: row.id }, data: { paymentStatus: "PAID", paidAt: new Date() } });
  const delivered = event(row);
  // The old handler also acknowledged the event as processed before accounting.
  await database.paymentEvent.create({ data: { provider: "stripe", providerEventId: (delivered as { id: string }).id, type: "checkout.session.completed", bookingId: row.id, status: "PROCESSED" } });
  assert.equal((await payments.receiveStripeEvent(delivered)).duplicate, true);
  assert.equal((await payments.receiveStripeEvent(delivered)).duplicate, true);
  await assertComplete(row.id, true);
});

test("a late paid event cannot resurrect or allocate a refunded booking", async () => {
  const row = await fixture();
  await payments.receiveStripeEvent(event(row));
  await database.booking.update({ where: { id: row.id }, data: { paymentStatus: "REFUNDED" } });
  await ledger.postFullRefundReversal(row.id);
  const before = await database.ledgerEntry.count({ where: { bookingId: row.id } });
  await payments.receiveStripeEvent(event(row));
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).paymentStatus, "REFUNDED");
  assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), before);
  assert.equal(await ledger.bookingLedgerBalance(row.id), 0);
  assert.equal((await notificationsFor(row.id)).length, 1);
});


for (const stage of ["ledger", "event", "outbox", "inventory"] as const) {
  test(`Paystack settlement atomically rolls back attempt and receipt on ${stage} failure`, async () => {
    const row = await fixture();
    await database.booking.update({ where: { id: row.id }, data: { paymentProvider: "paystack", stripeSessionId: null, stripePaymentIntentId: null } });
    const reference = `controlled-${row.id}`;
    eventIds.push(`paystack:charge:${reference}`);
    const transactionId = `1${Date.now()}${Math.floor(Math.random() * 1_000_000)}`;
    await database.paystackAttempt.create({ data: { bookingId: row.id, reference, amountCents: row.totalCents!, currency: "ZAR", mode: "test", status: "PENDING" } });
    const options = { bookingId: row.id, mode: "paystack" as const, provider: "paystack", chargedCents: row.totalCents!, paystackTransaction: { reference, transactionId } };
    injectFailure(stage);
    try { await assert.rejects(payments.markBookingPaid(options), new RegExp(`Injected ${stage} failure`)); }
    finally { globals.prisma = database; }
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).paymentStatus, "PENDING");
    const attempt = await database.paystackAttempt.findUniqueOrThrow({ where: { bookingId: row.id } });
    assert.equal(attempt.status, "PENDING");
    assert.equal(attempt.transactionId, null);
    assert.equal(await database.paymentEvent.count({ where: { providerEventId: `paystack:charge:${reference}` } }), 0);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
    assert.equal((await notificationsFor(row.id)).length, 0);
    await payments.markBookingPaid(options);
    await payments.markBookingPaid(options);
    await assertComplete(row.id);
    assert.equal((await database.paystackAttempt.findUniqueOrThrow({ where: { bookingId: row.id } })).transactionId, transactionId);
    assert.equal(await database.paymentEvent.count({ where: { providerEventId: `paystack:charge:${reference}`, status: "PROCESSED" } }), 1);
  });
}
