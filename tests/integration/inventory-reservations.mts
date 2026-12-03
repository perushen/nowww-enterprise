import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_inventory_no_provider_io", NOAH_QUOTE_SECRET: "synthetic-inventory-acceptance-quote-secret", NOWWW_STOCK_RESERVATION_SECONDS: "900" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Inventory acceptance forbids provider I/O"); };
const tag = randomUUID();
const customer = `qa-stock-customer-${tag}`, other = `qa-stock-other-${tag}`, merchant = `qa-stock-merchant-${tag}`;
const userIds = [customer, other, merchant];
const bookingIds: string[] = [];
let productId: string, vendorId: string;
let failedWrite: "orderLine" | "notificationDelivery" | "bookingEvent" | null = null;
function wrap(client: Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(client, { get(target, key) {
    const value = Reflect.get(target, key);
    if (key === failedWrite) return new Proxy(value, { get(model, method) {
      if (method === "createMany" || key === "bookingEvent" && (method === "create" || method === "upsert")) return async () => { throw new Error(`Injected inventory ${String(key)} rollback`); };
      const operation = Reflect.get(model, method); return typeof operation === "function" ? operation.bind(model) : operation;
    } });
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number; maxWait?: number }) => target.$transaction(tx => work(wrap(tx)), options);
  const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
} });
const quoteRoute = await import("../../app/api/agent/quote/route");
const confirmRoute = await import("../../app/api/agent/confirm/route");
const stockRoute = await import("../../app/api/vendors/products/stock/route");
const ack = await import("../../app/api/vendors/orders/ack/route");
const merchantProfile = await import("../../app/api/vendors/me/route");
const collected = await import("../../app/api/agent/collected/route");
const collection = await import("../../app/api/vendors/orders/collect/route");
const { markBookingPaid } = await import("../../lib/payments");
const { expireInventoryReservations, releaseInventoryReservations } = await import("../../lib/inventory");
const { resetRateLimits } = await import("../../lib/rate-limit");
function req(actor: string, body?: unknown, method = body === undefined ? "GET" : "POST") {
  return new Request("http://127.0.0.1/api/synthetic-inventory", { method, headers: { "content-type": "application/json", "x-nowww-user-id": actor }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function quote(actor = customer) {
  const response = await quoteRoute.POST(req(actor, { items: [{ productId, quantity: 1 }], fulfillment: "collection" }));
  assert.equal(response.status, 200);
  const result = await response.json(); bookingIds.push(`noah_${result.quote.id}`); return result;
}
const confirm = (token: string, actor = customer) => confirmRoute.POST(req(actor, { token, confirmed: true }));
const action = (bookingId: string, action: string, reason?: string) => ack.POST(req(merchant, { bookingId, action, reason }));
async function setStock(count: number | null, label: string | null = "500 ml · original") {
  const response = await stockRoute.PATCH(req(merchant, { productId, stockRemaining: count, variantLabel: label }, "PATCH"));
  assert.equal(response.status, 200); return await response.json();
}
before(async () => {
  await db.user.createMany({ data: userIds.map((id, index) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic inventory actor", role: index === 2 ? "VENDOR" : "USER" })) });
  vendorId = (await db.vendor.create({ data: { userId: merchant, businessName: "Synthetic Inventory Store", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic bottled item", price: 20, category: "grocery", available: true, priceConfirmed: true } })).id;
  for (const userId of userIds) await db.pushDevice.create({ data: { userId, platform: "WEB", token: `https://push.example.invalid/${userId}` } });
});
beforeEach(async () => {
  // Checkout limits now survive process-local resetRateLimits(). Keep each
  // independent scenario isolated without bypassing the real shared limiter:
  // the fault/retry scenario below still spends its full ten-request window.
  await db.rateLimitCounter.deleteMany({ where: { key: { in: userIds.map(id => `checkout:user:${id}`) } } });
});
after(async () => {
  failedWrite = null; globalThis.fetch = originalFetch;
  try {
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.supportCase.deleteMany({ where: { raisedById: { in: userIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.product.deleteMany({ where: { vendorId } });
    await db.vendor.deleteMany({ where: { id: vendorId } });
    await db.rateLimitCounter.deleteMany({ where: { key: { in: userIds.map(id => `checkout:user:${id}`) } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.inventoryReservation.count({ where: { bookingId: { in: bookingIds } } }), 0);
    assert.equal(await db.user.count({ where: { id: { in: userIds } } }), 0);
  } finally { globals.prisma = previous; await db.$disconnect(); }
});

test("actual finite SKU checkouts compete for the last unit without oversell or duplicate reservations", async () => {
  resetRateLimits(); await setStock(1);
  const quotes = await Promise.all([quote(customer), quote(other)]);
  assert.equal(quotes[0].quote.items[0].variantLabel, "500 ml · original");
  const responses = await Promise.all(quotes.map((row, index) => confirm(row.token, index ? other : customer)));
  assert.deepEqual(responses.map(row => row.status).sort(), [200, 409]);
  const winner = responses.findIndex(row => row.status === 200), id = `noah_${quotes[winner].quote.id}`;
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 0);
  assert.equal(await db.inventoryReservation.count({ where: { productId, state: "HELD" } }), 1);
  assert.equal(await db.booking.count({ where: { id: { in: quotes.map(row => `noah_${row.quote.id}`) } } }), 1, "Losing CAS cannot leave a payable booking");
  assert.equal((await confirm(quotes[winner].token, winner ? other : customer)).status, 200);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId: id } }), 1);
  await db.inventoryReservation.updateMany({ where: { bookingId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(await expireInventoryReservations(), 1); assert.equal(await expireInventoryReservations(), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 1);
});

test("a snapshot or required creation-audit failure rolls back booking, stock, reservation and history", async () => {
  resetRateLimits(); await setStock(1);
  const quoted = await quote(); const id = `noah_${quoted.quote.id}`;
  for (const stage of ["orderLine", "bookingEvent"] as const) {
    failedWrite = stage;
    try {
      const response = await confirm(quoted.token);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).code, "confirmation_unknown", "An injected database write error cannot certify a rejection to the browser");
    } finally { failedWrite = null; }
    assert.equal(await db.booking.count({ where: { id } }), 0);
    assert.equal(await db.inventoryReservation.count({ where: { bookingId: id } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: id } }), 0);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 1);
  }
  const repeated = await Promise.all(Array.from({length: 8}, () => confirm(quoted.token)));
  assert.deepEqual(repeated.map(response => response.status),Array(8).fill(200));
  assert.equal(await db.booking.count({where:{id}}),1);
  assert.equal(await db.orderLine.count({where:{bookingId:id}}),1);
  assert.equal(await db.inventoryReservation.count({where:{bookingId:id}}),1);
  assert.equal(await db.bookingEvent.count({where:{bookingId:id,event:"CREATED"}}),1,"Concurrent confirmations retain one required creation audit");
  assert.equal((await db.product.findUniqueOrThrow({where:{id:productId}})).stockRemaining,0);
  await db.inventoryReservation.updateMany({ where: { bookingId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await expireInventoryReservations();
});

test("expired pending checkout releases once atomically; late payment stays cancelled and held solely for return", async () => {
  resetRateLimits(); await setStock(1);
  const quoted = await quote(); assert.equal((await confirm(quoted.token)).status, 200);
  const id = `noah_${quoted.quote.id}`, sessionId = `synthetic-session-${tag}`;
  await db.booking.update({ where: { id }, data: { paymentStatus: "PENDING", stripeSessionId: sessionId, aiAgentLog: { source: "noah-commerce", vendorId, fulfillment: "collection", testMode: true, items: quoted.quote.items, stripeCheckout: { claimId: `synthetic-claim-${tag}`, amountCents: 2000, creditCents: 0, totalCents: 2000, currency: "zar", userId: customer, sessionId } } } });
  await db.inventoryReservation.updateMany({ where: { bookingId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  failedWrite = "notificationDelivery";
  try { await assert.rejects(expireInventoryReservations(), /Injected inventory notificationDelivery rollback/); }
  finally { failedWrite = null; }
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "PENDING");
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 0);
  assert.equal(await expireInventoryReservations(), 1);
  delete process.env.STRIPE_SECRET_KEY;
  // Synthetic provider fact, not evidence of a real payment or provider refund.
  await markBookingPaid({ bookingId: id, stripeSessionId: sessionId, provider: "stripe", mode: "webhook", chargedCents: 2000 });
  const late = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(late.status, "CANCELLED"); assert.equal(late.paymentStatus, "PAID"); assert.equal(late.dispatchReady, false);
  assert.equal((await db.inventoryReservation.findFirstOrThrow({ where: { bookingId: id } })).state, "RELEASED");
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 1);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId: id, account: "MERCHANT" } }), 0);
  assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: id }, _sum: { amountCents: true } }))._sum.amountCents, 0);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "REFUND_SUCCEEDED" } }), 0);
  assert.equal((await action(id, "prepare")).status, 409);
  Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_synthetic_inventory_no_provider_io" });
});

test("payment commits finite holds, pre-handover merchant rejection restores them, completed goods never auto-restock", async () => {
  resetRateLimits(); await setStock(1);
  const first = await quote(); assert.equal((await confirm(first.token)).status, 200);
  const rejectedId = `noah_${first.quote.id}`;
  await markBookingPaid({ bookingId: rejectedId, provider: "stripe", mode: "webhook" });
  assert.equal((await db.inventoryReservation.findFirstOrThrow({ where: { bookingId: rejectedId } })).state, "COMMITTED");
  await db.inventoryReservation.updateMany({ where: { bookingId: rejectedId }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(await expireInventoryReservations(), 0);
  assert.equal((await action(rejectedId, "reject", "The store cannot fulfil this SKU.")).status, 200);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 1);
  assert.equal((await action(rejectedId, "reject", "The store cannot fulfil this SKU.")).status, 200);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 1);
  const second = await quote(); assert.equal((await confirm(second.token)).status, 200);
  const completedId = `noah_${second.quote.id}`;
  await markBookingPaid({ bookingId: completedId, provider: "stripe", mode: "webhook" });
  await action(completedId, "prepare"); await action(completedId, "ready");
  assert.equal((await collected.POST(req(customer, { bookingId: completedId, confirmed: true }))).status, 409, "Customer cannot self-certify handover");
  const handover = await db.booking.findUniqueOrThrow({where:{id:completedId}});
  assert.equal((await collection.POST(req(merchant, { bookingId: completedId, code: handover.otpCode }))).status, 200);
  assert.equal(await db.$transaction(tx => releaseInventoryReservations(completedId, tx, true)), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 0);
  await db.product.update({ where: { id: productId }, data: { variantLabel: "Changed label after collection" } });
  const profile = await (await merchantProfile.GET(req(merchant))).json();
  assert.equal(profile.recentDemand.find((row: { id: string }) => row.id === completedId).aiAgentLog.items[0].variantLabel, "500 ml · original");
});

test("merchant-managed availability remains explicitly unknown and stock/variant updates stay tenant-scoped", async () => {
  resetRateLimits();
  assert.equal((await stockRoute.PATCH(req(customer, { productId, stockRemaining: 2 }, "PATCH"))).status, 403);
  for (const stockRemaining of [-1, 1.5, "2", 1000001, undefined]) assert.equal((await stockRoute.PATCH(req(merchant, { productId, stockRemaining }, "PATCH"))).status, 400);
  assert.equal((await stockRoute.PATCH(req(merchant, { productId: "other-store-sku", stockRemaining: 2 }, "PATCH"))).status, 404);
  const managed = await setStock(null, null); assert.equal(managed.availabilityMode, "merchant_managed");
  const quoted = await quote(); assert.equal(quoted.quote.items[0].variantLabel, undefined);
  assert.equal((await confirm(quoted.token)).status, 200);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId: `noah_${quoted.quote.id}` } }), 0, "Unknown counts are not disguised as finite reservations");
});
