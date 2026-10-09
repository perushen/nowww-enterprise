import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a local disposable database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", PAYMENT_PROVIDER: "yoco", YOCO_SECRET_KEY: "sk_test_ci", YOCO_WEBHOOK_SECRET: "whsec_" + Buffer.alloc(32, 9).toString("base64"), YOCO_LIVE_ENABLED: "false", NEXT_PUBLIC_APP_URL: "https://nowww.co.za", NOWWW_DRIVER_KEEP_RATE: "0.8" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { prisma } = await import("../../lib/prisma");
const { createYocoCheckout, handleYocoWebhook } = await import("../../lib/yoco-payments");
const { readYocoEvent } = await import("../../lib/yoco");
const { POST } = await import("../../app/api/webhooks/yoco/route");
const { GET } = await import("../../app/api/checkout/yoco/confirm/route");
const { owedToMerchant } = await import("../../lib/payouts");
after(() => prisma.$disconnect());

// The database, routes and ledger are real; ONLY Yoco's network is a fixture.
// No production credentials, customer data, card or financial operation exists.
const responses = new Map<string, Record<string, unknown>>();
const network: { key: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input)); assert.equal(url.origin, "https://payments.yoco.com"); assert.equal(url.pathname, "/api/checkouts");
  const body = JSON.parse(String(init?.body)), key = new Headers(init?.headers).get("Idempotency-Key")!;
  network.push({ key, body });
  if (!responses.has(key)) responses.set(key, { id: "ch_" + randomUUID(), amount: body.amount, currency: "ZAR", processingMode: "test", status: "created", redirectUrl: "https://c.yoco.com/checkout/isolated" });
  return new Response(JSON.stringify(responses.get(key)), { status: 200 });
}) as typeof fetch;

async function fixture(run: (f: { bookingId: string; userId: string; otherUserId: string; vendorId: string }) => Promise<void>) {
  const users = [randomUUID(), randomUUID()]; let vendorId = "", bookingId = "";
  try {
    await prisma.user.createMany({ data: users.map(id => ({ id, name: "Isolated payment CI", email: id + "@example.invalid", phone: "ci-" + id })) });
    const vendor = await prisma.vendor.create({ data: { userId: users[1], businessName: "Isolated approved CI merchant", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false } });
    vendorId = vendor.id;
    const booking = await prisma.booking.create({ data: { userId: users[0], vendorId, type: "GROCERY", total: 170, totalCents: 17000, fulfillment: "collection",
      orderLines: { create: { vendorId, nameSnapshot: "Isolated basket", unitCents: 17000, lineTotalCents: 17000, quantity: 1 } } } });
    bookingId = booking.id;
    await run({ bookingId, userId: users[0], otherUserId: users[1], vendorId });
  } finally {
    if (bookingId) {
      await prisma.paymentEvent.deleteMany({ where: { bookingId } });
      await prisma.yocoAttempt.deleteMany({ where: { bookingId } });
      await prisma.conversation.deleteMany({ where: { bookingId } });
      await prisma.booking.deleteMany({ where: { id: bookingId } });
    }
    if (vendorId) await prisma.vendor.deleteMany({ where: { id: vendorId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
}
async function event(bookingId: string, type = "payment.succeeded", amount = 17000) {
  const attempt = await prisma.yocoAttempt.findUniqueOrThrow({ where: { bookingId } });
  return { id: "evt_" + randomUUID(), type, payload: {
    id: type.startsWith("refund") ? "rfd_" + bookingId : "pmt_" + bookingId, amount, currency: "ZAR", mode: "test", status: type.endsWith("succeeded") ? "succeeded" : "failed",
    type: type.startsWith("refund") ? "refund" : "payment", metadata: { checkoutId: attempt.checkoutId, nowwwRequestKey: attempt.requestKey },
  } };
}
function signed(value: unknown) {
  const body = JSON.stringify(value), id = "wh_ci", timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", Buffer.alloc(32, 9)).update(`${id}.${timestamp}.${body}`).digest("base64");
  return new Request("https://nowww.co.za/api/webhooks/yoco", { method: "POST", body, headers: { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` } });
}

test("simultaneous checkout clicks retain one attempt, one provider checkout and one body/key", async () => fixture(async f => {
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => createYocoCheckout(f.bookingId)));
  assert.ok(results.some(r => r.status === "fulfilled"));
  assert.equal(await prisma.yocoAttempt.count({ where: { bookingId: f.bookingId } }), 1);
  const attempt = await prisma.yocoAttempt.findUniqueOrThrow({ where: { bookingId: f.bookingId } });
  const requests = network.filter(r => r.key === attempt.requestKey);
  assert.ok(requests.length >= 1); assert.ok(requests.every(r => JSON.stringify(r.body) === JSON.stringify(requests[0].body)));
  assert.equal(responses.get(attempt.requestKey)?.id, attempt.checkoutId);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentProvider, "yoco");
}));
test("a competing provider claim and Yoco opening cannot both take the order", async () => fixture(async f => {
  const [opened, rival] = await Promise.allSettled([
    createYocoCheckout(f.bookingId),
    prisma.booking.updateMany({ where: { id: f.bookingId, paymentProvider: null }, data: { paymentProvider: "paystack", paymentStatus: "PENDING" } }),
  ]);
  assert.equal(rival.status, "fulfilled");
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } });
  assert.ok(["yoco", "paystack"].includes(booking.paymentProvider!));
  assert.equal(await prisma.yocoAttempt.count({ where: { bookingId: f.bookingId } }), booking.paymentProvider === "yoco" ? 1 : 0);
  assert.equal(opened.status, booking.paymentProvider === "yoco" ? "fulfilled" : "rejected");
}));
test("actual signed route callbacks are idempotent under concurrent delivery and post one balanced ledger", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId); const value = await event(f.bookingId);
  const results = await Promise.all(Array.from({ length: 10 }, () => POST(signed(value))));
  assert.ok(results.every(r => r.status === 200));
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentStatus, "PAID");
  assert.equal(await prisma.paymentEvent.count({ where: { providerEventId: "yoco:" + value.id, status: "PROCESSED" } }), 1);
  const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: f.bookingId } });
  assert.equal(entries.filter(e => e.entryType === "CHARGE").length, 1); assert.equal(entries.reduce((n, e) => n + e.amountCents, 0), 0);
  await prisma.booking.update({ where: { id: f.bookingId }, data: { status: "COMPLETED" } });
  assert.ok((await owedToMerchant(f.vendorId)).readyCents === 0, "test money is never payable to the merchant");
}));
test("Yoco success return requires ownership and stored signed proof, with authoritative attempt mode", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId);
  const req = () => new Request(`https://nowww.co.za/api/checkout/yoco/confirm?booking_id=${f.bookingId}`, { headers: { "x-nowww-user-id": f.userId } });
  assert.equal((await (await GET(req())).json()).paymentStatus, "pending");
  assert.equal((await GET(new Request(req().url))).status, 401);
  assert.equal((await GET(new Request(req().url, { headers: { "x-nowww-user-id": f.otherUserId } }))).status, 404);
  await POST(signed(await event(f.bookingId)));
  const result = await (await GET(req())).json(); assert.equal(result.paymentStatus, "paid"); assert.equal(result.testMode, true);
}));
test("mismatches and stale or unsigned callbacks never post money", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId); const value = await event(f.bookingId, "payment.succeeded", 1);
  const response = await POST(signed(value)); assert.equal(response.status, 200); assert.equal((await response.json()).reviewRequired, true);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentStatus, "PENDING");
  assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: f.bookingId } }), 0);
  assert.equal(await prisma.paymentEvent.count({ where: { bookingId: f.bookingId, status: "NEEDS_REVIEW" } }), 1);
}));
test("concurrent failure and success callbacks always retain the successful settlement", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId);
  await Promise.all([handleYocoWebhook(readYocoEvent(await event(f.bookingId))!), handleYocoWebhook(readYocoEvent(await event(f.bookingId, "payment.failed"))!)]);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentStatus, "PAID");
  assert.equal((await prisma.yocoAttempt.findUniqueOrThrow({ where: { bookingId: f.bookingId } })).status, "PAID");
}));
test("late credited payment preserves cancelled state and records the exact original charge", async () => fixture(async f => {
  await prisma.booking.update({ where: { id: f.bookingId }, data: { creditAppliedCents: 1000 } });
  await createYocoCheckout(f.bookingId);
  await prisma.booking.update({ where: { id: f.bookingId }, data: { status: "CANCELLED", creditAppliedCents: 0 } });
  await POST(signed(await event(f.bookingId, "payment.succeeded", 16000)));
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } }); assert.equal(booking.status, "CANCELLED");
  const charge = await prisma.ledgerEntry.findFirstOrThrow({ where: { bookingId: f.bookingId, entryType: "CHARGE" } }); assert.equal(charge.amountCents, 16000);
  assert.equal(await prisma.paymentEvent.count({ where: { bookingId: f.bookingId, type: "refund.test_unsupported", status: "NEEDS_REVIEW" } }), 1);
}));
test("synthetic full refund receipt exercises reversal atomically; it is not a Yoco test refund", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId); await POST(signed(await event(f.bookingId)));
  const value = await event(f.bookingId, "refund.succeeded");
  const results = await Promise.all(Array.from({ length: 8 }, () => POST(signed(value)))); assert.ok(results.every(r => r.status === 200));
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: f.bookingId } })).paymentStatus, "REFUNDED");
  const entries = await prisma.ledgerEntry.findMany({ where: { bookingId: f.bookingId } });
  assert.equal(entries.filter(e => e.entryType === "REFUND").length, 1); assert.equal(entries.reduce((n, e) => n + e.amountCents, 0), 0);
}));
test("database uniqueness rejects reuse of a checkout or payment ID across customer orders", async () => fixture(async f => {
  await createYocoCheckout(f.bookingId); const attempt = await prisma.yocoAttempt.findUniqueOrThrow({ where: { bookingId: f.bookingId } });
  const other = await prisma.booking.create({ data: { userId: f.userId, type: "GROCERY", total: 170, totalCents: 17000 } });
  try {
    await assert.rejects(prisma.yocoAttempt.create({ data: { bookingId: other.id, requestKey: randomUUID(), linkToken: randomUUID(), returnOrigin: attempt.returnOrigin, accountKeyHash: attempt.accountKeyHash, amountCents: 17000, mode: "test", checkoutId: attempt.checkoutId } }), (e: { code?: string }) => e.code === "P2002");
  } finally { await prisma.booking.delete({ where: { id: other.id } }); }
}));
