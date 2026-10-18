import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_substitution_no_provider_io", NOAH_QUOTE_SECRET: "synthetic-substitution-local-quote-secret" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient }; const previous = globals.prisma;
const originalFetch = globalThis.fetch; globalThis.fetch = async () => { throw new Error("Substitution acceptance forbids provider I/O"); };
const tag = randomUUID(), customer = `qa-sub-customer-${tag}`, stranger = `qa-sub-stranger-${tag}`, merchant = `qa-sub-merchant-${tag}`;
const users = [customer, stranger, merchant], bookingIds: string[] = [];
let vendorId: string, originalSku: string, replacementSku: string, differentPriceSku: string;
let failOutbox = false;
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number; maxWait?: number }) => target.$transaction(tx => work(new Proxy(tx, { get(transaction, model) {
    const value = Reflect.get(transaction, model);
    if (model === "notificationDelivery" && failOutbox) return new Proxy(value, { get(delegate, operation) { if (operation === "createMany") return async () => { throw new Error("Injected substitution outbox failure"); }; const method = Reflect.get(delegate, operation); return typeof method === "function" ? method.bind(delegate) : method; } });
    return typeof value === "function" ? value.bind(transaction) : value;
  } })), options);
  const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
} });
const route = await import("../../app/api/bookings/[id]/substitutions/route");
const ack = await import("../../app/api/vendors/orders/ack/route");
const merchantProfile = await import("../../app/api/vendors/me/route");
const confirmRoute = await import("../../app/api/agent/confirm/route");
const { prepareQuote, signQuote } = await import("../../lib/agent-commerce");
const { markBookingPaid } = await import("../../lib/payments");
const { resetRateLimits } = await import("../../lib/rate-limit");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
function req(actor: string, body?: unknown) { return new Request("http://127.0.0.1/api/synthetic-substitution", { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-nowww-user-id": actor }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
const decide = (bookingId: string, offerId: string, actor = customer, action = "approve", confirmed = true) => route.POST(req(actor, { action, offerId, confirmed }), ctx(bookingId));
const ready = (bookingId: string) => ack.POST(req(merchant, { bookingId, action: "ready" }));
async function paidOrder(quantity = 1) {
  resetRateLimits(); await db.product.updateMany({ where: { vendorId }, data: { stockRemaining: 10 } });
  const quote = await prepareQuote(customer, [{ productId: originalSku, quantity }]);
  const id = `noah_${quote.id}`; bookingIds.push(id);
  assert.equal((await confirmRoute.POST(req(customer, { token: signQuote(quote), confirmed: true }))).status, 200);
  await markBookingPaid({ bookingId: id, provider: "stripe", mode: "webhook" });
  assert.equal((await ack.POST(req(merchant, { bookingId: id, action: "prepare" }))).status, 200);
  return { id, line: await db.orderLine.findFirstOrThrow({ where: { bookingId: id } }) };
}
async function propose(id: string, lineId: string, sku = replacementSku) {
  return route.POST(req(merchant, { action: "propose", orderLineId: lineId, replacementProductId: sku, reason: "The original SKU cannot be supplied today." }), ctx(id));
}
before(async () => {
  await db.user.createMany({ data: users.map((id, index) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic substitution actor", role: index === 2 ? "VENDOR" : "USER" })) });
  vendorId = (await db.vendor.create({ data: { userId: merchant, businessName: "Synthetic Substitution Store", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  originalSku = (await db.product.create({ data: { vendorId, name: "Synthetic original SKU", variantLabel: "red · 500 ml", price: 20, category: "grocery", stockRemaining: 10, available: true } })).id;
  replacementSku = (await db.product.create({ data: { vendorId, name: "Synthetic replacement SKU", variantLabel: "blue · 500 ml", price: 20, category: "grocery", stockRemaining: 10, available: true } })).id;
  differentPriceSku = (await db.product.create({ data: { vendorId, name: "Synthetic different-price SKU", price: 25, category: "grocery", stockRemaining: 10, available: true } })).id;
  for (const userId of users) await db.pushDevice.create({ data: { userId, platform: "WEB", token: `https://push.example.invalid/${userId}` } });
});
after(async () => {
  failOutbox = false; globalThis.fetch = originalFetch;
  try { await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } }); await db.booking.deleteMany({ where: { id: { in: bookingIds } } }); await db.product.deleteMany({ where: { vendorId } }); await db.vendor.deleteMany({ where: { id: vendorId } }); await db.user.deleteMany({ where: { id: { in: users } } }); assert.equal(await db.substitutionOffer.count({ where: { bookingId: { in: bookingIds } } }), 0); }
  finally { globals.prisma = previous; await db.$disconnect(); }
});

test("actual substitution handlers require explicit customer approval and atomically transfer stock once with immutable paid lines", async () => {
  const { id, line } = await paidOrder(2);
  assert.equal((await route.GET(req(stranger), ctx(id))).status, 404);
  assert.equal((await propose(id, line.id, differentPriceSku)).status, 400);
  assert.equal(await db.substitutionOffer.count({ where: { bookingId: id } }), 0);
  const proposed = await propose(id, line.id); assert.equal(proposed.status, 200); const offer = (await proposed.json()).offer;
  assert.equal((await propose(id, line.id)).status, 200, "Exact retries reuse one pending review");
  assert.equal(await db.substitutionOffer.count({ where: { bookingId: id } }), 1);
  assert.equal((await ready(id)).status, 409, "An unresolved offer cannot silently become a ready bag");
  assert.equal((await decide(id, offer.id, stranger)).status, 404);
  assert.equal((await decide(id, offer.id, customer, "approve", false)).status, 400);
  assert.equal((await decide(id, offer.id, merchant)).status, 404);
  const before = await db.product.findMany({ where: { id: { in: [originalSku, replacementSku] } }, orderBy: { id: "asc" }, select: { id: true, stockRemaining: true } });
  failOutbox = true;
  try { assert.equal((await decide(id, offer.id)).status, 409); } finally { failOutbox = false; }
  assert.deepEqual(await db.product.findMany({ where: { id: { in: [originalSku, replacementSku] } }, orderBy: { id: "asc" }, select: { id: true, stockRemaining: true } }), before);
  assert.equal((await db.substitutionOffer.findUniqueOrThrow({ where: { id: offer.id } })).state, "PENDING");
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUBSTITUTION_ACCEPTED" } }), 0);
  const decisions = await Promise.all([decide(id, offer.id), decide(id, offer.id)]); assert.deepEqual(decisions.map(row => row.status), [200, 200]);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: originalSku } })).stockRemaining, 10);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementSku } })).stockRemaining, 8);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUBSTITUTION_ACCEPTED", actorType: "CUSTOMER", actorId: customer } }), 1);
  assert.deepEqual(await db.orderLine.findUniqueOrThrow({ where: { id: line.id } }), line, "The original paid line is immutable");
  const booking = await db.booking.findUniqueOrThrow({ where: { id } }); assert.equal(booking.totalCents, 4000); assert.equal(booking.paymentStatus, "PAID");
  const profile = await (await merchantProfile.GET(req(merchant))).json(); assert.equal(profile.recentDemand.find((row: { id: string }) => row.id === id).aiAgentLog.items[0].name, offer.nameSnapshot);
  assert.equal((await ready(id)).status, 200);
  assert.equal((await propose(id, line.id)).status, 409, "Readiness closes replacement review");
});

test("offer expiry, decline, stock depletion and merchant/price changes never become implicit acceptance", async () => {
  const { id, line } = await paidOrder();
  const offer = (await (await propose(id, line.id)).json()).offer;
  await db.product.update({ where: { id: replacementSku }, data: { stockRemaining: 0 } });
  assert.equal((await decide(id, offer.id)).status, 409);
  assert.equal((await db.substitutionOffer.findUniqueOrThrow({ where: { id: offer.id } })).state, "PENDING");
  await db.product.update({ where: { id: replacementSku }, data: { stockRemaining: 10, price: 21 } });
  assert.equal((await decide(id, offer.id)).status, 409);
  await db.product.update({ where: { id: replacementSku }, data: { price: 20 } });
  await db.vendor.update({ where: { id: vendorId }, data: { approvalStatus: "SUSPENDED" } });
  try { assert.equal((await decide(id, offer.id)).status, 409); } finally { await db.vendor.update({ where: { id: vendorId }, data: { approvalStatus: "APPROVED" } }); }
  await db.substitutionOffer.update({ where: { id: offer.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expired = await decide(id, offer.id); assert.equal(expired.status, 200); assert.equal((await expired.json()).state, "EXPIRED");
  assert.equal((await ready(id)).status, 409);
  const second = (await (await propose(id, line.id)).json()).offer;
  const declined = await decide(id, second.id, customer, "decline"); assert.equal(declined.status, 200); assert.equal((await declined.json()).state, "DECLINED");
  assert.equal((await ready(id)).status, 409);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUBSTITUTION_ACCEPTED" } }), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementSku } })).stockRemaining, 10);
});

test("a replacement already in the basket preserves every remaining SKU allocation", async () => {
  resetRateLimits(); await db.product.updateMany({ where: { vendorId }, data: { stockRemaining: 10 } });
  const quote = await prepareQuote(customer, [{ productId: originalSku, quantity: 1 }, { productId: replacementSku, quantity: 2 }]);
  const id = `noah_${quote.id}`; bookingIds.push(id);
  assert.equal((await confirmRoute.POST(req(customer, { token: signQuote(quote), confirmed: true }))).status, 200);
  await markBookingPaid({ bookingId: id, provider: "stripe", mode: "webhook" });
  const line = await db.orderLine.findFirstOrThrow({ where: { bookingId: id, productId: originalSku } });
  const offer = (await (await propose(id, line.id)).json()).offer;
  assert.equal((await decide(id, offer.id)).status, 200);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementSku } })).stockRemaining, 7);
  assert.equal((await db.inventoryReservation.findFirstOrThrow({ where: { bookingId: id, productId: replacementSku, state: "COMMITTED" } })).quantity, 3);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: originalSku } })).stockRemaining, 10);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).totalCents, 6000);
});
