import assert from "node:assert/strict";
import { createHmac, randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";

const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(dbUrl.hostname));
assert.equal(dbUrl.pathname, "/nowww_ci");
assert.equal(dbUrl.search, "");
assert(!process.env.VERCEL_ENV && process.env.NODE_ENV !== "production");

const key = "sk_live_fixture_" + randomUUID();
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true",
  PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: key, PAYSTACK_LIVE_ENABLED: "true",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
});

const { prisma } = await import("../../lib/prisma");
const { POST: checkout } = await import("../../app/api/checkout/route");
const { POST: webhook } = await import("../../app/api/webhooks/paystack/route");
const { POST: cancel } = await import("../../app/api/bookings/[id]/cancel/route");
const { GET: receipt } = await import("../../app/api/bookings/[id]/route");
const { GET: reconcile } = await import("../../app/api/admin/payments/route");
const { lastWebhookAt } = await import("../../lib/webhook-receipt");

test("simulated signed Paystack callbacks settle and reverse one PostgreSQL order once", async t => {
  const userId = randomUUID(), ops = randomUUID(), bookingId = randomUUID();
  const transaction = randomInt(1e9), refundId = randomInt(1e9);
  const amount = 8500, currency = "ZAR", domain = "live";
  let reference = "", refundPosts = 0;
  const refund = { id: refundId, amount, currency, domain, transaction, status: "pending" };
  const pendingRead = Promise.withResolvers<void>();
  const releasePending = Promise.withResolvers<void>();
  const heartbeat = { name: "webhook:paystack:live" };
  const previous = await prisma.opsHeartbeat.findUnique({ where: heartbeat });
  const beforeTest = await lastWebhookAt("paystack:test");

  // No real network or credentials. Only the provider transport is simulated.
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.paystack.co");
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const ok = (data: unknown) => Response.json({ status: true, data });
    switch (url.pathname) {
      case "/transaction/initialize":
        assert.equal(body.amount, amount);
        assert.equal(JSON.parse(body.metadata).bookingId, bookingId);
        reference = body.reference;
        return ok({ reference, authorization_url: "https://checkout.paystack.com/fixture" });
      case "/transaction/verify/" + reference:
        return ok({ id: transaction, status: "success", reference, amount, domain, currency,
          metadata: { bookingId, userId } });
      case "/refund":
        assert.equal(body.transaction, String(transaction));
        assert.equal(body.amount, amount);
        refundPosts++;
        return ok(refund);
      case "/refund/" + refundId: {
        const snapshot = ok(refund);
        if (refund.status === "pending") {
          pendingRead.resolve();
          await releasePending.promise;
        }
        return snapshot;
      }
      default:
        throw Error("Unexpected external call");
    }
  });
  const req = (id: string, data?: object) => new Request("http://localhost/api", {
    method: data ? "POST" : "GET", body: JSON.stringify(data),
    headers: { "content-type": "application/json", "x-nowww-user-id": id },
  });
  const context = { params: Promise.resolve({ id: bookingId }) };
  const details = async () => (await (await receipt(req(userId), context)).json()).booking;
  const send = async (event: string, data: object, valid = true) => {
    const body = JSON.stringify({ event, data });
    const signature = createHmac("sha512", valid ? key : "wrong").update(body).digest("hex");
    const response = await webhook(new Request("http://localhost/api/webhooks/paystack", {
      method: "POST", body, headers: { "x-paystack-signature": signature },
    }));
    assert.equal(response.status, valid ? 200 : 400);
    if (valid) assert.deepEqual(await response.json(), { received: true });
  };
  try {
    for (const id of [userId, ops]) await prisma.user.create({ data: {
      id, name: "Fixture", role: id === ops ? "ADMIN" : "USER", email: id + "@example.invalid", phone: id,
    } });
    await prisma.booking.create({ data: {
      id: bookingId, userId, type: "GROCERY", total: 85, totalCents: amount,
      orderLines: { create: { nameSnapshot: "Fixture pack", quantity: 1, unitCents: 7000, lineTotalCents: 7000 } },
    } });
    const started = await checkout(req(userId, { provider: "paystack", bookingId }));
    assert.equal(started.status, 200);
    assert.equal((await started.json()).testMode, false);
    await send("charge.success", { reference }, false);
    assert.deepEqual(await lastWebhookAt("paystack:live"), previous?.ranAt ?? null);
    assert.equal((await details()).paymentStatus, "PENDING");
    assert.equal(await prisma.ledgerEntry.count({ where: { bookingId } }), 0);
    for (let i = 0; i < 2; i++) await send("charge.success", { reference });
    const paid = await details();
    assert.deepEqual([paid.id, paid.totalCents, paid.paymentStatus], [bookingId, amount, "PAID"]);
    assert(await lastWebhookAt("paystack:live"));
    assert.deepEqual(await lastWebhookAt("paystack:test"), beforeTest);
    assert.equal((await cancel(req(userId, {}), context)).status, 200);
    assert.equal((await details()).paymentStatus, "PAID", "pending refund must remain pending");
    // The first lookup starts before settlement but returns after both retries.
    const delayed = send("refund.pending", { id: refundId });
    const processed = () => send("refund.processed", { id: refundId });
    try {
      await Promise.race([pendingRead.promise, delayed.then(() => assert.fail("no pending lookup"))]);
      refund.status = "processed";
      await Promise.all([processed(), processed()]);
    } finally {
      releasePending.resolve();
      await delayed;
    }
    const attempt = await prisma.paystackAttempt.findUniqueOrThrow({ where: { bookingId } });
    const event = await prisma.paymentEvent.findUniqueOrThrow({
      where: { providerEventId: "paystack:refund:" + refundId },
    });
    assert.deepEqual([attempt.refundStatus, event.type, event.status], ["processed", "refund.processed", "PROCESSED"]);
    // A lost ledger write must be repairable even after the booking was refunded.
    const missing = await prisma.ledgerEntry.deleteMany({
      where: { bookingId, reference: bookingId + ":charge:reversal" },
    });
    assert.equal(missing.count, 1);
    await processed();
    assert.equal(refundPosts, 1);
    const closed = await details();
    assert.deepEqual([closed.id, closed.status, closed.paymentStatus], [bookingId, "CANCELLED", "REFUNDED"]);
    const where = { bookingId };
    const events = await prisma.paymentEvent.findMany({ where });
    assert.deepEqual(events.map(e => e.type).sort(), ["charge.success", "refund.processed"]);
    assert(events.every(e => e.amountCents === amount && e.status === "PROCESSED"));
    const ledger = await prisma.ledgerEntry.findMany({ where });
    assert.equal(ledger.length, 6);
    assert.equal(ledger.reduce((sum, e) => sum + e.amountCents, 0), 0);
    assert.equal(ledger.find(e => e.entryType === "REFUND")?.amountCents, -amount);
    for (const entry of ledger.filter(e => !e.reference.endsWith(":reversal"))) {
      assert.equal(ledger.find(e => e.reference === entry.reference + ":reversal")?.amountCents, -entry.amountCents);
    }
    const report = await (await reconcile(req(ops))).json();
    assert(!report.bookings.unbackedRefunds.some((b: { bookingId: string }) => b.bookingId === bookingId));
    assert.equal(await prisma.bookingEvent.count({ where: { bookingId, event: "REFUND_SUCCEEDED" } }), 1);
  } finally {
    await prisma.paymentEvent.deleteMany({ where: { bookingId } });
    await prisma.paystackAttempt.deleteMany({ where: { bookingId } });
    await prisma.booking.deleteMany({ where: { id: bookingId } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, ops] } } });
    if (previous) await prisma.opsHeartbeat.update({ where: heartbeat, data: { ranAt: previous.ranAt, detail: previous.detail ?? undefined } });
    else await prisma.opsHeartbeat.deleteMany({ where: heartbeat });
    await prisma.$disconnect();
  }
});
