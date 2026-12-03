import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "true", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_operating_no_provider_io", NOAH_QUOTE_SECRET: "synthetic-operating-quote-secret-no-provider" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient }, previous = globals.prisma;
const tag = randomUUID(), ids = ["customer", "merchant", "other", "admin", "newowner"].map(x => `operating-${tag}-${x}`);
let vendorId: string, otherVendorId: string, productId: string;
let beforeTransaction: (() => Promise<void>) | undefined, afterOwnerLock: (() => Promise<void>) | undefined, failAudit = false;
function wrap(tx: Prisma.TransactionClient) {
  return new Proxy(tx, { get(client, key) {
    if (key === "$queryRaw") return async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const rows = await tx.$queryRaw(strings, ...values);
      if (strings.join("").includes("FOR SHARE OF u") && afterOwnerLock) { const action = afterOwnerLock; afterOwnerLock = undefined; await action(); }
      return rows;
    };
    if (key === "merchantOperatingAudit") return new Proxy(tx.merchantOperatingAudit, { get(model, operation) {
      if (operation === "create") return async (...args: Parameters<typeof model.create>) => { if (failAudit) { failAudit = false; throw new Error("Synthetic audit persistence failure"); } return model.create(...args); };
      const value = Reflect.get(model, operation); return typeof value === "function" ? value.bind(model) : value;
    } });
    const value = Reflect.get(client, key); return typeof value === "function" ? value.bind(client) : value;
  } });
}
globals.prisma = new Proxy(db, { get(client, key) {
  if (key === "$transaction") return async <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number }) => {
    if (beforeTransaction) { const action = beforeTransaction; beforeTransaction = undefined; await action(); }
    return client.$transaction(tx => work(wrap(tx)), options);
  };
  const value = Reflect.get(client, key); return typeof value === "function" ? value.bind(client) : value;
} });
const commerce = await import("../../lib/agent-commerce");
const operating = await import("../../lib/merchant-operating-store");
const merchant = await import("../../app/api/vendors/operations/route");
const admin = await import("../../app/api/admin/merchant-operations/route");
const { markBookingPaid } = await import("../../lib/payments");
const { fulfilMerchantOrder } = await import("../../lib/merchant-fulfilment");
const collect = await import("../../app/api/vendors/orders/collect/route");
const cancel = await import("../../app/api/bookings/[id]/cancel/route");
const policy = (maxActiveOrders = 1, maxOrderCents = 100_000) => ({ version: 1, timeZone: "Africa/Johannesburg", weekly: Object.fromEntries(Array.from({ length: 7 }, (_, n) => [String(n), [{ open: "00:00", close: "24:00" }]])), overrides: {}, maxActiveOrders, maxOrderCents });
const request = (path: string, actor?: string, body?: object) => new Request(`http://127.0.0.1${path}`, { method: body ? "PATCH" : "GET", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const adminPatch = (body: object, actor = ids[3]) => admin.PATCH(request("/api/admin/merchant-operations", actor, body));
const ownQuote = () => commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }]);
const state = (options = {}) => operating.readMerchantOperatingState(vendorId, db, options);
before(async () => {
  await db.user.createMany({ data: ids.map((id, n) => ({ id, email: `${id}@example.invalid`, phone: id, name: "Synthetic operating actor", role: n === 3 ? "ADMIN" : n === 1 || n === 2 || n === 4 ? "VENDOR" : "USER" })) });
  vendorId = (await db.vendor.create({ data: { userId: ids[1], businessName: "Synthetic operating store", services: ["GROCERY"], approvalStatus: "APPROVED", operatingPolicy: policy() } })).id;
  otherVendorId = (await db.vendor.create({ data: { userId: ids[2], businessName: "Synthetic other store", services: ["GROCERY"], approvalStatus: "APPROVED", operatingPolicy: policy() } })).id;
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic operating SKU", price: 20, category: "grocery", available: true, priceConfirmed: true, stockRemaining: 1000 } })).id;
});
beforeEach(async () => {
  beforeTransaction = undefined; afterOwnerLock = undefined; failAudit = false;
  await db.booking.updateMany({ where: { userId: ids[0] }, data: { status: "CANCELLED" } });
  await db.vendor.update({ where: { id: vendorId }, data: { userId: ids[1], approvalStatus: "APPROVED", acceptingOrders: true, operatingPolicy: policy() } });
});
after(async () => {
  beforeTransaction = undefined; afterOwnerLock = undefined; failAudit = false;
  try {
    await db.paymentEvent.deleteMany({ where: { booking: { userId: ids[0] } } });
    await db.conversation.deleteMany({ where: { booking: { userId: ids[0] } } });
    await db.booking.deleteMany({ where: { userId: ids[0] } });
    await db.notification.deleteMany({ where: { userId: { in: ids } } });
    await db.product.deleteMany({ where: { vendorId } });
    await db.vendor.deleteMany({ where: { id: { in: [vendorId, otherVendorId] } } });
    await db.rateLimitCounter.deleteMany({ where: { key: { in: ids.flatMap(id => [`claim:user:${id}`, `checkout:user:${id}`]) } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  } finally { globals.prisma = previous; await db.$disconnect(); }
});

test("two independently reviewed quotes race for capacity one: one booking, line and stock reservation commit", async () => {
  const [first, second] = await Promise.all([ownQuote(), ownQuote()]);
  const results = await Promise.allSettled([commerce.confirmQuote(first), commerce.confirmQuote(second)]);
  assert.equal(results.filter(x => x.status === "fulfilled").length, 1);
  assert.equal(results.filter(x => x.status === "rejected").length, 1);
  const orders = await db.booking.findMany({ where: { id: { in: [`noah_${first.id}`, `noah_${second.id}`] } } });
  assert.equal(orders.length, 1); assert.equal(await db.orderLine.count({ where: { bookingId: orders[0].id } }), 1);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId: orders[0].id } }), 1);
  assert.equal((await state()).activeOrders, 1);
});
test("duplicate confirmations recover the exact original obligation while full, paused and after hours", async () => {
  const quote = await ownQuote(), order = await commerce.confirmQuote(quote);
  await db.vendor.update({ where: { id: vendorId }, data: { acceptingOrders: false, operatingPolicy: { ...policy(), weekly: Object.fromEntries(Array.from({ length: 7 }, (_, n) => [String(n), []])) } } });
  const repeated = await Promise.all(Array.from({ length: 3 }, () => commerce.confirmQuote(quote)));
  assert.deepEqual(repeated.map(x => x.id), [order.id, order.id, order.id]);
  assert.equal(await db.booking.count({ where: { id: order.id } }), 1); assert.equal(await db.orderLine.count({ where: { bookingId: order.id } }), 1);
});
test("pause committed after quote preflight blocks the new commitment atomically", async () => {
  const quote = await ownQuote(), stock = (await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining;
  beforeTransaction = async () => { await db.vendor.update({ where: { id: vendorId }, data: { acceptingOrders: false } }); };
  await assert.rejects(commerce.confirmQuote(quote), /paused/i);
  assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0);
  assert.equal(await db.orderLine.count({ where: { bookingId: `noah_${quote.id}` } }), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, stock);
});
test("a changed approved amount limit is rechecked after preflight under the merchant lock", async () => {
  const quote = await ownQuote();
  beforeTransaction = async () => { await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: policy(1, 1999) } }); };
  await assert.rejects(commerce.confirmQuote(quote), /limit/i);
  assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0);
});
test("merchant owner rebinding while confirmation waits cannot use an unlocked replacement owner", async () => {
  const quote = await ownQuote();
  afterOwnerLock = async () => { await db.vendor.update({ where: { id: vendorId }, data: { userId: ids[4] } }); };
  await assert.rejects(commerce.confirmQuote(quote), /Merchant account changed/i);
  assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0);
});
test("capacity counts the full cohort, unpaid and refunded nonterminal orders, with terminal release", async () => {
  await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: policy(2) } });
  await db.booking.createMany({ data: Array.from({ length: 205 }, (_, n) => ({ id: `operating-history-${tag}-${n}`, userId: ids[0], vendorId, type: "GROCERY" as const, fulfillment: "collection", status: n < 2 ? "PENDING" as const : "COMPLETED" as const, paymentStatus: n === 0 ? "UNPAID" as const : "REFUNDED" as const, total: 20, totalCents: 2000, createdAt: n < 2 ? new Date("2020-01-01") : new Date() })) });
  assert.equal((await state()).activeOrders, 2); assert.equal((await state()).evaluation.canAcceptNewOrders, false);
  await db.booking.update({ where: { id: `operating-history-${tag}-0` }, data: { status: "CANCELLED" } });
  assert.equal((await state()).activeOrders, 1); assert.equal((await state()).evaluation.canAcceptNewOrders, true);
  await db.booking.update({ where: { id: `operating-history-${tag}-1` }, data: { status: "COMPLETED" } });
  assert.equal((await state()).activeOrders, 0);
});
test("the total limit is inclusive and authorized customer cancellation releases admission capacity", async () => {
  await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: policy(1, 2000) } });
  assert.equal((await state({ totalCents: 2000 })).evaluation.canAcceptNewOrders, true);
  assert.equal((await state({ totalCents: 2001 })).evaluation.status, "OVER_ORDER_LIMIT");
  const quote = await ownQuote();
  const order = await commerce.confirmQuote(quote);
  assert.equal((await state()).activeOrders, 1);
  const cancelled = await cancel.POST(new Request(`http://127.0.0.1/api/bookings/${order.id}/cancel`, { method: "POST", headers: { "x-nowww-user-id": ids[0], "content-type": "application/json" }, body: JSON.stringify({ reason: "Synthetic customer changed plans" }) }), { params: Promise.resolve({ id: order.id }) });
  assert.equal(cancelled.status, 200); assert.equal((await state()).activeOrders, 0);
  assert.equal((await ownQuote()).totalCents, 2000);
});
test("South African local midnight, weekend schedules and explicit public-holiday overrides are authoritative", async () => {
  const scheduled = { ...policy(), weekly: { ...policy().weekly, "0": [], "1": [{ open: "00:00", close: "01:00" }] } };
  await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: scheduled } });
  assert.equal((await state({ now: new Date("2026-10-18T21:59:00Z") })).evaluation.status, "CLOSED");
  const monday = await state({ now: new Date("2026-10-18T22:00:00Z") }); assert.equal(monday.evaluation.localDate, "2026-10-19"); assert.equal(monday.evaluation.status, "OPEN");
  assert.equal((await state({ now: new Date("2026-10-18T23:00:00Z") })).evaluation.status, "CLOSED");
  assert.equal((await state({ now: new Date("2026-12-25T10:00:00Z") })).evaluation.status, "CLOSED");
  await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: { ...scheduled, overrides: { "2026-12-25": [{ open: "10:00", close: "14:00" }] } } } });
  assert.equal((await state({ now: new Date("2026-12-25T10:00:00Z") })).evaluation.status, "OPEN");
});
test("merchant settings cannot select another tenant, approve policy or bypass reason/version checks", async () => {
  for (const body of [ { expectedRevision: 0, reason: "Pause for synthetic review", acceptingOrders: false, vendorId: otherVendorId }, { expectedRevision: 0, reason: "Pause for synthetic review", acceptingOrders: false, policy: policy() }, { expectedRevision: 0, reason: "short", acceptingOrders: false } ]) {
    assert.equal((await merchant.PATCH(request("/api/vendors/operations", ids[1], body))).status, 400);
  }
  assert.equal((await merchant.GET(request("/api/vendors/operations"))).status, 401);
  assert.equal((await merchant.GET(request("/api/vendors/operations", ids[0]))).status, 403);
  assert.ok([401, 403].includes((await admin.GET(request(`/api/admin/merchant-operations?vendorId=${vendorId}`, ids[1]))).status));
  assert.equal((await db.vendor.findUniqueOrThrow({ where: { id: otherVendorId } })).acceptingOrders, true);
});
test("concurrent reasoned operator decisions use CAS: one revision and one private audit", async () => {
  const row = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  const results = await Promise.all([adminPatch({ vendorId, expectedRevision: row.operatingRevision, reason: "Synthetic first operator decision", acceptingOrders: false }), adminPatch({ vendorId, expectedRevision: row.operatingRevision, reason: "Synthetic second operator decision", acceptingOrders: true })]);
  assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
  const current = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } }); assert.equal(current.operatingRevision, row.operatingRevision + 1);
  const audit = await db.merchantOperatingAudit.findMany({ where: { vendorId, revision: current.operatingRevision } }); assert.equal(audit.length, 1); assert.equal(audit[0].actorId, ids[3]); assert.equal(audit[0].actorRole, "ADMIN"); assert.ok(audit[0].reason.length >= 10);
});
test("an audit persistence failure rolls settings and revision back in the same transaction", async () => {
  const row = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } }); failAudit = true;
  const response = await adminPatch({ vendorId, expectedRevision: row.operatingRevision, reason: "Synthetic rollback safety decision", acceptingOrders: false }); assert.ok(response.status >= 400);
  const current = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } }); assert.equal(current.operatingRevision, row.operatingRevision); assert.equal(current.acceptingOrders, row.acceptingOrders);
  assert.equal(await db.merchantOperatingAudit.count({ where: { vendorId, revision: row.operatingRevision + 1 } }), 0);
});
test("overlapping intervals and impossible local override dates cannot enter approved settings", async () => {
  const revision = (await db.vendor.findUniqueOrThrow({ where: { id: vendorId } })).operatingRevision;
  for (const broken of [{ ...policy(), weekly: { ...policy().weekly, "1": [{ open: "08:00", close: "12:00" }, { open: "11:00", close: "14:00" }] } }, { ...policy(), overrides: { "2026-02-30": [] } }, { ...policy(), timeZone: "UTC" }]) assert.equal((await adminPatch({ vendorId, expectedRevision: revision, reason: "Synthetic invalid policy decision", policy: broken })).status, 400);
  assert.equal((await db.vendor.findUniqueOrThrow({ where: { id: vendorId } })).operatingRevision, revision);
});
test("a paused merchant can prepare, verify and complete its already paid collection, releasing capacity", async () => {
  const quote = await ownQuote(), order = await commerce.confirmQuote(quote);
  await markBookingPaid({ bookingId: order.id, mode: "demo", provider: "demo" });
  await db.vendor.update({ where: { id: vendorId }, data: { acceptingOrders: false } });
  await fulfilMerchantOrder(ids[1], order.id, "prepare"); await fulfilMerchantOrder(ids[1], order.id, "ready");
  const ready = await db.booking.findUniqueOrThrow({ where: { id: order.id } });
  const response = await collect.POST(new Request("http://127.0.0.1/api/vendors/orders/collect", { method: "POST", headers: { "x-nowww-user-id": ids[1], "content-type": "application/json" }, body: JSON.stringify({ bookingId: order.id, code: ready.otpCode }) })); assert.equal(response.status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: order.id } })).status, "COMPLETED"); assert.equal((await state()).activeOrders, 0);
});
test("operating audit denies direct browser grants and remains protected by RLS after accidental CRUD grants", async () => {
  const client = new pg.Client({ connectionString: target.toString() }); await client.connect(); const role = `qa_operating_${randomUUID().replaceAll("-", "")}`;
  try {
    const posture = await client.query('SELECT relrowsecurity FROM pg_class WHERE oid=\'public."MerchantOperatingAudit"\'::regclass'); assert.equal(posture.rows[0].relrowsecurity, true);
    const grants = await client.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') AND has_table_privilege(oid, 'public.\"MerchantOperatingAudit\"', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')"); assert.deepEqual(grants.rows, []);
    await client.query("BEGIN"); await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`); await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON "MerchantOperatingAudit" TO "${role}"`); await client.query(`SET LOCAL ROLE "${role}"`);
    assert.deepEqual((await client.query('SELECT * FROM "MerchantOperatingAudit"')).rows, []); assert.equal((await client.query('UPDATE "MerchantOperatingAudit" SET reason=\'forged\'')).rowCount, 0);
    await client.query("SAVEPOINT forbidden"); await assert.rejects(client.query('INSERT INTO "MerchantOperatingAudit" (id,"vendorId","actorId","actorRole",reason,revision,previous,next) VALUES ($1,$2,$3,\'ADMIN\',\'forged audit\',999,\'{}\',\'{}\')', [`forged-${tag}`, vendorId, ids[0]]), (error: unknown) => (error as { code?: string }).code === "42501"); await client.query("ROLLBACK TO SAVEPOINT forbidden");
  } finally { await client.query("ROLLBACK"); await client.end(); }
});

test("targeted operator history is tenant-scoped and absent from merchant and bulk summaries", async () => {
  const row = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  const reason = "Synthetic confidential branch-specific review";
  assert.equal((await adminPatch({ vendorId, expectedRevision: row.operatingRevision, reason, acceptingOrders: false })).status, 200);
  const response = await admin.GET(request(`/api/admin/merchant-operations?vendorId=${vendorId}`, ids[3])); assert.equal(response.status, 200);
  const payload = await response.json(); assert.equal(payload.merchants.length, 1); assert.equal(payload.merchants[0].vendorId, vendorId);
  assert.ok(payload.merchants[0].recentDecisions.some((item: { reason: string }) => item.reason === reason));
  assert.doesNotMatch(JSON.stringify(payload), /"previous"|"next"|example.invalid|synthetic-phone/);
  const other = await (await admin.GET(request(`/api/admin/merchant-operations?vendorId=${otherVendorId}`, ids[3]))).json(); assert.doesNotMatch(JSON.stringify(other), new RegExp(reason));
  const own = await (await merchant.GET(request(`/api/vendors/operations?vendorId=${otherVendorId}`, ids[1]))).json(); assert.equal(own.vendorId, vendorId); assert.equal("recentDecisions" in own, false); assert.doesNotMatch(JSON.stringify(own), new RegExp(reason));
  const list = await (await admin.GET(request("/api/admin/merchant-operations", ids[3]))).json(); assert.doesNotMatch(JSON.stringify(list), new RegExp(reason)); assert.ok(list.merchants.every((item: object) => !("recentDecisions" in item)));
});

test("merchant pause and resume are audited for its own branch and cannot approve a closed policy", async () => {
  const closedPolicy = { ...policy(), weekly: Object.fromEntries(Array.from({ length: 7 }, (_, n) => [String(n), []])) };
  await db.vendor.update({ where: { id: vendorId }, data: { operatingPolicy: closedPolicy } });
  const original = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } });
  const pause = await merchant.PATCH(request("/api/vendors/operations", ids[1], { expectedRevision: original.operatingRevision, reason: "Synthetic store staffing pause", acceptingOrders: false })); assert.equal(pause.status, 200);
  const paused = await pause.json(); assert.equal(paused.vendorId, vendorId); assert.equal(paused.evaluation.status, "PAUSED");
  const resume = await merchant.PATCH(request("/api/vendors/operations", ids[1], { expectedRevision: paused.revision, reason: "Synthetic staffing resumed review", acceptingOrders: true })); assert.equal(resume.status, 200);
  const resumed = await resume.json(); assert.equal(resumed.evaluation.status, "CLOSED"); assert.equal(resumed.evaluation.canAcceptNewOrders, false);
  const current = await db.vendor.findUniqueOrThrow({ where: { id: vendorId } }); assert.deepEqual(current.operatingPolicy, closedPolicy); assert.equal(current.approvalStatus, original.approvalStatus);
  const audit = await db.merchantOperatingAudit.findMany({ where: { vendorId, revision: { gt: original.operatingRevision } } }); assert.equal(audit.length, 2); assert.ok(audit.every(item => item.actorId === ids[1] && item.actorRole === "MERCHANT"));
  assert.equal((await db.vendor.findUniqueOrThrow({ where: { id: otherVendorId } })).acceptingOrders, true);
});
