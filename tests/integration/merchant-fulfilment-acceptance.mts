import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOAH_QUOTE_SECRET: "synthetic-merchant-local-acceptance-secret", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_no_provider_calls" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Outbound provider calls are forbidden in merchant acceptance"); };
const tag = randomUUID();
const customer = `qa-merchant-customer-${tag}`, merchant = `qa-merchant-owner-${tag}`, otherMerchant = `qa-merchant-other-${tag}`, driverUser = `qa-merchant-driver-${tag}`, operator = `qa-merchant-operator-${tag}`;
const userIds = [customer, merchant, otherMerchant, driverUser, operator];
const bookingIds: string[] = [];
let vendorId: string, driverId: string, productId: string;
const pickup = { address: "Synthetic merchant pickup only", lat: -29.85, lng: 31.02 };
const dropoff = { address: "Synthetic customer destination only", lat: -29.88, lng: 31.05 };
let failure: "supportCase" | "bookingEvent" | "notificationDelivery" | "ledgerEntry" | null = null;
let scopeTimeout = false;

function wrap(client: PrismaClient | Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(client, { get(target, key) {
    const value = Reflect.get(target, key);
    if (["supportCase", "bookingEvent", "notificationDelivery", "ledgerEntry", "user", "booking"].includes(String(key))) return new Proxy(value, { get(model, operation) {
      const method = Reflect.get(model, operation);
      if (typeof method !== "function") return method;
      return async (...args: unknown[]) => {
        if (key === failure && ["create", "createMany"].includes(String(operation))) throw new Error(`Injected merchant ${String(key)} failure`);
        if (operation === "findMany" && (key === "user" || key === "booking" && scopeTimeout)) {
          const input = args[0] as { where?: Prisma.UserWhereInput };
          args[0] = { ...input, where: { AND: [input.where ?? {}, { id: { in: key === "user" ? userIds : bookingIds } }] } };
        }
        return method.apply(model, args);
      };
    } });
    return typeof value === "function" ? value.bind(target) : value;
  } }) as Prisma.TransactionClient;
}
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number; maxWait?: number }) => target.$transaction(tx => work(wrap(tx)), options);
  return Reflect.get(wrap(target), key);
} });
const ack = await import("../../app/api/vendors/orders/ack/route");
const quoteRoute = await import("../../app/api/agent/quote/route");
const confirmRoute = await import("../../app/api/agent/confirm/route");
const collected = await import("../../app/api/agent/collected/route");
const collection = await import("../../app/api/vendors/orders/collect/route");
const renewOtp = await import("../../app/api/bookings/[id]/otp/route");
const jobs = await import("../../app/api/drivers/jobs/route");
const detail = await import("../../app/api/bookings/[id]/route");
const { markBookingPaid } = await import("../../lib/payments");
const { postSettlement } = await import("../../lib/ledger");
const { resetRateLimits } = await import("../../lib/rate-limit");
function req(actor: string | undefined, body?: unknown, path = "/api/vendors/orders/ack") {
  return new Request(`http://127.0.0.1${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const act = (bookingId: string, action: string, reason?: string, actor = merchant) => ack.POST(req(actor, { bookingId, action, reason }));
const job = (bookingId: string, action: string, code?: string) => jobs.POST(req(driverUser, { bookingId, action, otp: code }, "/api/drivers/jobs"));
before(async () => {
  await db.user.createMany({ data: userIds.map((id, index) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic merchant acceptance actor", role: index === 1 || index === 2 ? "VENDOR" : index === 3 ? "DRIVER" : index === 4 ? "ADMIN" : "USER" })) });
  vendorId = (await db.vendor.create({ data: { userId: merchant, businessName: "Synthetic Acceptance Market", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  await db.vendor.create({ data: { userId: otherMerchant, businessName: "Synthetic Other Market", services: ["GROCERY"], approvalStatus: "APPROVED" } });
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic meal for isolated proof", price: 20, category: "grocery", available: true, priceConfirmed: true } })).id;
  driverId = (await db.driver.create({ data: { userId: driverUser, vehicle: "Synthetic vehicle", approvalStatus: "APPROVED", status: "ONLINE", rideProduct: "go", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } })).id;
  for (const userId of userIds) await db.pushDevice.create({ data: { userId, platform: "WEB", token: `https://push.example.invalid/${userId}` } });
});
after(async () => {
  failure = null; scopeTimeout = false; globalThis.fetch = originalFetch;
  try {
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.supportCase.deleteMany({ where: { raisedById: { in: userIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.product.deleteMany({ where: { vendor: { userId: { in: userIds } } } });
    await db.vendor.deleteMany({ where: { userId: { in: userIds } } });
    await db.driver.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.booking.count({ where: { id: { in: bookingIds } } }), 0);
    assert.equal(await db.user.count({ where: { id: { in: userIds } } }), 0);
  } finally { globals.prisma = previous; await db.$disconnect(); }
});
async function paidOrder(fulfillment = "delivery") {
  resetRateLimits();
  const id = `qa-merchant-booking-${randomUUID()}`; bookingIds.push(id);
  await db.booking.create({ data: { id, userId: customer, vendorId, type: "GROCERY", fulfillment, merchantStatus: "PENDING", paymentStatus: "PAID", paymentProvider: "stripe", paidAt: new Date(), total: fulfillment === "delivery" ? 30 : 20, totalCents: fulfillment === "delivery" ? 3000 : 2000, pickup, otpCode: "123456", ...(fulfillment === "delivery" ? { dropoff, otpCode: "123456", pickupCode: "654321" } : {}), aiAgentLog: { source: "noah-commerce", vendorId, fulfillment, transportCents: fulfillment === "delivery" ? 1000 : 0, testMode: true, items: [{ productId, name: "Synthetic meal for isolated proof", unitCents: 2000, quantity: 1 }] }, orderLines: { create: { nameSnapshot: "Synthetic meal for isolated proof", vendorId, productId, unitCents: 2000, quantity: 1, lineTotalCents: 2000 } } } });
  await postSettlement(id);
  return id;
}

test("actual collection quote/payment/merchant/receipt handlers preserve snapshots and never dispatch a driver", async () => {
  resetRateLimits();
  const quoted = await quoteRoute.POST(req(customer, { items: [{ productId, quantity: 2 }], fulfillment: "collection" }, "/api/agent/quote"));
  assert.equal(quoted.status, 200);
  const { token } = await quoted.json();
  const confirmed = await confirmRoute.POST(req(customer, { token, confirmed: true }, "/api/agent/confirm"));
  assert.equal(confirmed.status, 200);
  const id = (await confirmed.json()).bookingId; bookingIds.push(id);
  assert.equal((await act(id, "prepare")).status, 409, "Unpaid orders cannot be prepared");
  await markBookingPaid({ bookingId: id, provider: "stripe", mode: "webhook" });
  await db.product.update({ where: { id: productId }, data: { name: "Renamed synthetic product", price: 25 } });
  assert.equal((await act(id, "ready")).status, 409, "Preparation cannot be skipped");
  assert.equal((await act(id, "prepare")).status, 200);
  assert.equal((await act(id, "ready")).status, 200);
  const ready = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(ready.status, "ARRIVED"); assert.equal(ready.dispatchReady, false); assert.equal(ready.driverId, null);
  assert.equal((await job(id, "accept")).status, 404);
  const feed = await (await jobs.GET(req(driverUser))).json();
  assert.ok(!feed.jobs.some((row: { id: string }) => row.id === id));
  assert.equal((await collected.POST(req(otherMerchant, { bookingId: id, confirmed: true }))).status, 404);
  assert.equal((await collected.POST(req(customer, { bookingId: id, confirmed: true }))).status, 409, "Customer cannot self-certify collection");
  assert.equal((await collection.POST(req(otherMerchant, { bookingId: id, code: ready.otpCode }))).status, 404);
  assert.equal((await collection.POST(req(customer, { bookingId: id, code: ready.otpCode }))).status, 403);
  assert.equal((await collection.POST(req(merchant, { bookingId: id, code: ready.otpCode }))).status, 200);
  assert.equal((await collection.POST(req(merchant, { bookingId: id, code: ready.otpCode }))).status, 200);
  assert.equal((await collected.POST(req(customer, { bookingId: id, confirmed: true }))).status, 200, "Legacy route only reads previously verified completion");
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "COLLECTION_CONFIRMED" } }), 1);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId: id, entryType: "DRIVER_EARNING" } }), 0);
  assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: id }, _sum: { amountCents: true } }))._sum.amountCents, 0);
  const line = await db.orderLine.findFirstOrThrow({ where: { bookingId: id } });
  assert.equal(line.nameSnapshot, "Synthetic meal for isolated proof"); assert.equal(line.unitCents, 2000); assert.equal(line.quantity, 2);
  await db.product.update({ where: { id: productId }, data: { name: line.nameSnapshot, price: 20 } });
});

test("collection completion rolls back the handover, audit and settlement when required audit or outbox fails", async () => {
  const id = await paidOrder("collection");
  await act(id, "prepare"); await act(id, "ready");
  const ledgerBefore = await db.ledgerEntry.count({ where: { bookingId: id } });
  for (const stage of ["bookingEvent", "notificationDelivery"] as const) {
    failure = stage;
    try { assert.equal((await collection.POST(req(merchant, { bookingId: id, code: "123456" }))).status, 409); }
    finally { failure = null; }
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "ARRIVED");
    assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "COMPLETED" } }), 0);
    assert.equal(await db.ledgerEntry.count({ where: { bookingId: id } }), ledgerBefore);
  }
  assert.equal((await collection.POST(req(merchant, { bookingId: id, code: "123456" }))).status, 200);
});

test("paid delivery waits for merchant readiness then uses distinct pickup and delivery verification", async () => {
  const id = await paidOrder();
  assert.equal((await job(id, "accept")).status, 409);
  assert.equal((await act(id, "prepare")).status, 200);
  assert.equal((await job(id, "accept")).status, 409);
  assert.equal((await act(id, "ready")).status, 200);
  assert.equal((await act(id, "reject", "The item is unavailable.")).status, 409);
  assert.equal((await job(id, "accept")).status, 200);
  assert.equal((await job(id, "start", "123456")).status, 400);
  assert.equal((await job(id, "start", "654321")).status, 200);
  assert.equal((await job(id, "complete", "123456")).status, 409);
  await db.driver.update({ where: { id: driverId }, data: { currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
  assert.equal((await job(id, "arrive")).status, 200);
  assert.equal((await job(id, "complete", "654321")).status, 400);
  assert.equal((await job(id, "complete", "123456")).status, 200);
  const done = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(done.pickupVerified, true); assert.equal(done.otpVerified, true); assert.equal(done.status, "COMPLETED");
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "DELIVERY_VERIFIED" } }), 1);
  assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: id }, _sum: { amountCents: true } }))._sum.amountCents, 0);
  await db.driver.update({ where: { id: driverId }, data: { currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date() } });
});

test("reasoned merchant rejection is atomic, retry-safe and never claims an unverified refund", async () => {
  const id = await paidOrder();
  assert.equal((await ack.POST(req(undefined, { bookingId: id, action: "reject", reason: "Item unavailable" }))).status, 401);
  assert.equal((await act(id, "reject", "Item unavailable", customer)).status, 403);
  assert.equal((await act(id, "reject", "Item unavailable", otherMerchant)).status, 404);
  assert.equal((await act(id, "reject", "short")).status, 400);
  for (const stage of ["supportCase", "bookingEvent", "notificationDelivery"] as const) {
    failure = stage;
    try { assert.equal((await act(id, "reject", "We cannot fulfil this item.")).status, 409); }
    finally { failure = null; }
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "PENDING");
    assert.equal(await db.supportCase.count({ where: { bookingId: id } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "CANCELLED" } }), 0);
  }
  const results = await Promise.all([act(id, "reject", "We cannot fulfil this item."), act(id, "reject", "We cannot fulfil this item.")]);
  assert.deepEqual(results.map(response => response.status), [200, 200]);
  for (const response of results) assert.equal((await response.json()).refundStatus, "follow_up");
  const rejected = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(rejected.status, "CANCELLED"); assert.equal(rejected.merchantStatus, "REJECTED"); assert.equal(rejected.paymentStatus, "PAID"); assert.equal(rejected.dispatchReady, false);
  assert.equal(rejected.totalCents, 3000);
  assert.equal(await db.supportCase.count({ where: { bookingId: id, raisedAs: "MERCHANT" } }), 1);
  const event = await db.bookingEvent.findFirstOrThrow({ where: { bookingId: id, event: "CANCELLED" } });
  assert.equal((event.metadata as { reason: string }).reason, "We cannot fulfil this item.");
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "REFUND_REQUESTED" } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "REFUND_SUCCEEDED" } }), 0);
  const notices = await db.notification.findMany({ where: { type: "MERCHANT_REJECTED", data: { path: ["bookingId"], equals: id } }, include: { deliveries: true } });
  assert.equal(notices.length, 3);
  assert.ok(notices.every(notice => notice.deliveries.length === 1 && notice.deliveries[0].status === "PENDING"), "Queued outbox is not handset delivery proof");
  assert.equal((await act(id, "prepare")).status, 409);
  assert.equal((await job(id, "accept")).status, 409);
});

test("merchant timeout is visible and escalated once without deciding cancellation or inventing refund success", async () => {
  const id = await paidOrder("collection");
  await db.booking.update({ where: { id }, data: { paidAt: new Date(Date.now() - 3 * 3600000) } });
  const response = await detail.GET(req(customer), { params: Promise.resolve({ id }) });
  assert.equal(response.status, 200); assert.equal((await response.json()).booking.merchantOverdue, true);
  const { flagMerchantTimeouts } = await import("../../lib/recovery");
  scopeTimeout = true;
  try { assert.equal(await flagMerchantTimeouts(), 1); assert.equal(await flagMerchantTimeouts(), 0); }
  finally { scopeTimeout = false; }
  const waiting = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(waiting.status, "PENDING"); assert.equal(waiting.paymentStatus, "PAID"); assert.equal(waiting.merchantStatus, "PENDING");
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "REFUND_SUCCEEDED" } }), 0);
  assert.equal(await db.notification.count({ where: { userId: customer, type: "MERCHANT_OVERDUE", data: { path: ["bookingId"], equals: id } } }), 1);
});

test("merchant readiness and its audit/outbox roll back together before dispatch opens", async () => {
  const id = await paidOrder();
  assert.equal((await act(id, "prepare")).status, 200);
  failure = "notificationDelivery";
  try { assert.equal((await act(id, "ready")).status, 409); }
  finally { failure = null; }
  const held = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(held.merchantStatus, "PREPARING"); assert.equal(held.dispatchReady, false); assert.equal(held.dispatchOpenedAt, null);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "MERCHANT_READY" } }), 0);
  assert.equal(await db.notification.count({ where: { type: "MERCHANT_READY", data: { path: ["bookingId"], equals: id } } }), 0);
  assert.equal((await job(id, "accept")).status, 409);
  assert.equal((await act(id, "ready")).status, 200);
});

test("approved merchant may reject a preparing collection, while proposals and suspended accounts cannot act", async () => {
  const id = await paidOrder("collection");
  await db.vendor.update({ where: { id: vendorId }, data: { proposalOnly: true } });
  try { assert.equal((await act(id, "reject", "Our counter cannot fulfil today.")).status, 403); }
  finally { await db.vendor.update({ where: { id: vendorId }, data: { proposalOnly: false } }); }
  await db.vendor.update({ where: { id: vendorId }, data: { approvalStatus: "SUSPENDED" } });
  try { assert.equal((await act(id, "prepare")).status, 403); }
  finally { await db.vendor.update({ where: { id: vendorId }, data: { approvalStatus: "APPROVED" } }); }
  assert.equal((await act(id, "prepare")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "IN_PROGRESS");
  assert.equal((await act(id, "reject", "Our counter cannot fulfil today.")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "CANCELLED");
  assert.equal((await collected.POST(req(customer, { bookingId: id, confirmed: true }))).status, 409);
});


test("collection wrong-attempt budget and expired code fail closed until customer renewal, with no driver assignment", async () => {
  const id = await paidOrder("collection");
  assert.equal((await collection.POST(req(merchant, { bookingId: id, code: "123456" }))).status, 409, "Not ready yet");
  await act(id, "prepare"); await act(id, "ready");
  const failures = await Promise.all(Array.from({length: 7}, () => collection.POST(req(merchant, { bookingId: id, code: "999999" }))));
  assert.deepEqual(failures.map(r => r.status).sort(), [400,400,400,400,400,429,429]);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id}})).otpAttempts,5);
  assert.equal((await collection.POST(req(merchant, { bookingId: id, code: "123456" }))).status, 429);
  assert.equal(await db.bookingEvent.count({where:{bookingId:id,event:"COMPLETED"}}),0);
  await db.booking.update({where:{id},data:{lifecycleUpdatedAt:new Date(Date.now()-61000)}});
  const renewed = await renewOtp.POST(req(customer,{action:"resend"}),{params:Promise.resolve({id})});
  assert.equal(renewed.status,200);
  const fresh = await db.booking.findUniqueOrThrow({where:{id}});
  assert.notEqual(fresh.otpCode,"123456");
  const expiredAt = new Date(Date.now()-3600000).toISOString();
  await db.booking.update({where:{id},data:{aiAgentLog:{...(fresh.aiAgentLog as Record<string,never>),handoverCodes:{delivery:{issuedAt:expiredAt,expiresAt:expiredAt}}},lifecycleUpdatedAt:new Date(Date.now()-61000)}});
  assert.equal((await collection.POST(req(merchant,{bookingId:id,code:fresh.otpCode}))).status,409);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id}})).status,"ARRIVED");
  assert.equal((await renewOtp.POST(req(customer,{action:"resend"}),{params:Promise.resolve({id})})).status,200);
  const refreshed = await db.booking.findUniqueOrThrow({where:{id}});
  assert.equal((await collection.POST(req(merchant,{bookingId:id,code:refreshed.otpCode}))).status,200);
  const final = await db.booking.findUniqueOrThrow({where:{id}});
  assert.equal(final.otpVerified,true); assert.equal(final.driverId,null); assert.equal(final.dispatchReady,false);
  assert.equal(await db.dispatchOffer.count({where:{bookingId:id}}),0);
});
