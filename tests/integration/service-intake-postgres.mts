import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "false", NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED: "false", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_intake_no_provider_io", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic_intake_no_provider_io", NOAH_QUOTE_SECRET: "synthetic-intake-quote-secret-no-provider", NOWWW_PARCEL_ENABLED: "true", NOWWW_PARCEL_SUPPORTED_SIZES: "small", NOWWW_PARCEL_POLICY_VERSION: "synthetic-only", NOWWW_PARCEL_SERVICE_POLICY: "Synthetic test parcel policy, never an approved operating policy" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient }, previous = globals.prisma;
const tag = randomUUID(), ids = ["customer", "merchant", "driver", "admin", "other"].map(label => `intake-${tag}-${label}`);
const scopes = ["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] as const;
type Scope = typeof scopes[number];
let vendorId = "", productId = "", driverId = "", routeCalls = 0;
let originalControls: Array<{ scope: string; accepting: boolean; revision: number }> = [];
type Hooks = { afterShared?: () => Promise<void>; afterExclusive?: () => Promise<void>; failDecision?: boolean };
let hooks: Hooks = {};
const pickup = { address: "Synthetic intake pickup", lat: 1.01, lng: 1.01 }, dropoff = { address: "Synthetic intake destination", lat: 1.02, lng: 1.02 };
const parcel = { version: 1, senderName: "Synthetic Sender", recipientName: "Synthetic Recipient", pickupInstructions: "At the gate", dropoffInstructions: "At reception", description: "Sealed synthetic box", size: "small", handlingInstructions: "Keep upright", contactDisclosureConsent: false, policyVersion: "synthetic-only", policyAccepted: true };
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => { const url = new URL(String(input)); assert.equal(url.hostname, "api.mapbox.com", "Only the intercepted synthetic routing boundary may be requested"); routeCalls++; return Response.json({ routes: [{ distance: 2000, duration: 300, geometry: { type: "LineString", coordinates: [[pickup.lng, pickup.lat], [dropoff.lng, dropoff.lat]] } }] }); };
function wrap(tx: Prisma.TransactionClient): Prisma.TransactionClient {
  return new Proxy(tx, { get(client, key) {
    if (key === "$queryRaw") return async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const result = await tx.$queryRaw(strings, ...values), query = strings.join("");
      if (query.includes('"ServiceIntakeControl"')) {
        if (query.includes("FOR SHARE") && values[0] === "MERCHANT_COLLECTION" && hooks.afterShared) { const action = hooks.afterShared; hooks.afterShared = undefined; await action(); }
        if (query.includes("FOR UPDATE") && values[0] === "GLOBAL" && hooks.afterExclusive) { const action = hooks.afterExclusive; hooks.afterExclusive = undefined; await action(); }
      }
      return result;
    };
    if (key === "serviceIntakeDecision") return new Proxy(tx.serviceIntakeDecision, { get(model, operation) {
      if (operation === "create") return async (...args: Parameters<typeof model.create>) => { if (hooks.failDecision) { hooks.failDecision = false; throw new Error("Synthetic decision persistence failure"); } return model.create(...args); };
      const value = Reflect.get(model, operation); return typeof value === "function" ? value.bind(model) : value;
    } });
    const value = Reflect.get(client, key); return typeof value === "function" ? value.bind(client) : value;
  } });
}
globals.prisma = new Proxy(db, { get(client, key) {
  if (key === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout?: number }) => client.$transaction(tx => work(wrap(tx)), { timeout: 20_000, ...options });
  const value = Reflect.get(client, key); return typeof value === "function" ? value.bind(client) : value;
} });
const commerce = await import("../../lib/agent-commerce");
const transport = await import("../../lib/transport");
const intake = await import("../../lib/service-intake-store");
const admin = await import("../../app/api/admin/service-intake/route");
const bookingRoute = await import("../../app/api/bookings/[id]/route");
const jobs = await import("../../app/api/drivers/jobs/route");
const chat = await import("../../app/api/chat/route");
const thread = await import("../../app/api/chat/[id]/route");
const collect = await import("../../app/api/vendors/orders/collect/route");
const { markBookingPaid } = await import("../../lib/payments");
const { fulfilMerchantOrder } = await import("../../lib/merchant-fulfilment");
const { resetRateLimits } = await import("../../lib/rate-limit");
const req = (path: string, actor?: string, method = "GET", body?: object) => new Request(`http://127.0.0.1${path}`, { method, headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
async function decide(scope: Scope, accepting: boolean) { const row = await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope } }); return intake.updateServiceIntake(ids[3], { scope, accepting, expectedRevision: row.revision, reason: `Synthetic ${scope} intake decision` }); }
const collectionQuote = () => commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }]);
const deliveryQuote = () => commerce.prepareQuote(ids[0], [{ productId, quantity: 1 }], dropoff);
const rideQuote = () => transport.prepareTransport(ids[0], { service: "RIDE", pickup, dropoff, productId: "go" });
const parcelQuote = () => transport.prepareTransport(ids[0], { service: "DELIVERY", pickup, dropoff, parcel });
const act = (id: string, action: string, otp?: string) => jobs.POST(req("/api/drivers/jobs", ids[2], "POST", { bookingId: id, action, ...(otp ? { otp } : {}) }));
function latch() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
async function waitForControlLock() {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const rows = await db.$queryRaw<Array<{ waiting: number }>>`SELECT count(*)::integer AS waiting FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%ServiceIntakeControl%'`;
    if (rows[0].waiting > 0) return;
    await delay(20);
  }
  assert.fail("Expected a real PostgreSQL control-row lock wait");
}
async function restoreControls() {
  await db.serviceIntakeDecision.deleteMany({ where: { actorId: { in: ids } } });
  for (const row of originalControls) await db.serviceIntakeControl.upsert({ where: { scope: row.scope }, update: { accepting: row.accepting, revision: row.revision }, create: row });
}
before(async () => {
  originalControls = await db.serviceIntakeControl.findMany({ orderBy: { scope: "asc" } });
  assert.equal(originalControls.length, 5); assert.ok(originalControls.every(row => row.accepting && row.revision === 0), "Suite requires the untouched synthetic migration compatibility controls"); assert.equal(await db.serviceIntakeDecision.count(), 0);
  await db.user.createMany({ data: ids.map((id, n) => ({ id, email: `${id}@example.invalid`, phone: id, name: "Synthetic intake actor", role: n === 1 ? "VENDOR" : n === 2 ? "DRIVER" : n === 3 ? "ADMIN" : "USER", ...(n === 1 ? { address: pickup } : {}) })) });
  vendorId = (await db.vendor.create({ data: { userId: ids[1], businessName: "Synthetic Intake Store", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic intake SKU", price: 20, category: "grocery", available: true, priceConfirmed: true, stockRemaining: 1000 } })).id;
  driverId = (await db.driver.create({ data: { userId: ids[2], approvalStatus: "APPROVED", status: "ONLINE", vehicle: "Synthetic intake vehicle", rideProduct: "go", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } })).id;
});
beforeEach(async () => {
  hooks = {}; routeCalls = 0; resetRateLimits(); await restoreControls();
  await db.booking.updateMany({ where: { userId: ids[0] }, data: { status: "CANCELLED", driverId: null } });
  await db.driver.update({ where: { id: driverId }, data: { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date() } });
});
after(async () => {
  hooks = {}; globalThis.fetch = originalFetch;
  try {
    await restoreControls();
    await db.conversation.deleteMany({ where: { booking: { userId: ids[0] } } });
    await db.paymentEvent.deleteMany({ where: { booking: { userId: ids[0] } } });
    await db.booking.deleteMany({ where: { userId: ids[0] } });
    await db.notification.deleteMany({ where: { userId: { in: ids } } });
    await db.product.deleteMany({ where: { vendorId } }); await db.vendor.deleteMany({ where: { id: vendorId } });
    await db.driver.deleteMany({ where: { id: driverId } });
    await db.rateLimitCounter.deleteMany({ where: { key: { in: ids.flatMap(id => [`claim:user:${id}`, `checkout:user:${id}`]) } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  } finally { globals.prisma = previous; await db.$disconnect(); }
});

test("migration40 seeds compatibility switches without inventing reviewed operator decisions", async () => {
  const state = await intake.readServiceIntakeSnapshot();
  assert.equal(state.controls.length, 5); assert.ok(state.controls.every(control => control.accepting && control.revision === 0 && control.reviewStatus === "UNREVIEWED" && control.latestDecision === null));
});
test("GLOBAL pause blocks all four new-quote services before paid routing, including test mode", async () => {
  await decide("GLOBAL", false);
  for (const quote of [collectionQuote, deliveryQuote, rideQuote, parcelQuote]) await assert.rejects(quote(), /paused/);
  assert.equal(routeCalls, 0); assert.equal(await db.booking.count({ where: { userId: ids[0], status: { not: "CANCELLED" } } }), 0);
});
test("collection pause leaves delivery quote and its fee-preserving confirmation independent", async () => {
  const delivery = await deliveryQuote(); await decide("MERCHANT_COLLECTION", false);
  await assert.rejects(collectionQuote(), /paused/); const order = await commerce.confirmQuote(delivery);
  assert.equal(order.totalCents, delivery.totalCents); assert.ok(delivery.deliveryCents! > 0); assert.equal(order.fulfillment, "delivery");
});
test("merchant delivery pause leaves collection, ride and parcel requests independent", async () => {
  await decide("MERCHANT_DELIVERY", false); await assert.rejects(deliveryQuote(), /paused/);
  await commerce.confirmQuote(await collectionQuote()); await transport.confirmTransport(await rideQuote()); await transport.confirmTransport(await parcelQuote());
  assert.equal(await db.booking.count({ where: { userId: ids[0], status: "PENDING" } }), 3);
});
test("ride pause does not stop parcel or merchant collection and delivery", async () => {
  await decide("RIDE", false); await assert.rejects(rideQuote(), /paused/);
  await transport.confirmTransport(await parcelQuote()); await commerce.confirmQuote(await collectionQuote()); await commerce.confirmQuote(await deliveryQuote());
});
test("parcel pause leaves rides independent without overriding the GLOBAL stop", async () => {
  await decide("PARCEL", false); await assert.rejects(parcelQuote(), /paused/); await transport.confirmTransport(await rideQuote());
  await decide("GLOBAL", false); await decide("RIDE", true); await assert.rejects(rideQuote(), /paused/);
});
test("operator pause after four reviewed quotes rejects every new confirmation without partial persistence", async () => {
  const collection = await collectionQuote(), delivery = await deliveryQuote(), ride = await rideQuote(), parcelFare = await parcelQuote();
  await decide("GLOBAL", false);
  for (const confirm of [() => commerce.confirmQuote(collection), () => commerce.confirmQuote(delivery), () => transport.confirmTransport(ride), () => transport.confirmTransport(parcelFare)]) await assert.rejects(confirm(), /paused/);
  const ids = [`noah_${collection.id}`, `noah_${delivery.id}`, `trip_${ride.id}`, `trip_${parcelFare.id}`];
  assert.equal(await db.booking.count({ where: { id: { in: ids } } }), 0); assert.equal(await db.orderLine.count({ where: { bookingId: { in: ids } } }), 0); assert.equal(await db.inventoryReservation.count({ where: { bookingId: { in: ids } } }), 0);
});
test("a committing collection holds real shared control locks until the booking and snapshots commit before a GLOBAL pause", async () => {
  const quote = await collectionQuote(), entered = latch(), release = latch();
  hooks.afterShared = async () => { entered.resolve(); await release.promise; };
  const confirming = commerce.confirmQuote(quote); await entered.promise;
  const pausing = decide("GLOBAL", false);
  try { await waitForControlLock(); assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0); }
  finally { release.resolve(); }
  const order = await confirming; await pausing;
  assert.equal(order.id, `noah_${quote.id}`); assert.equal(await db.orderLine.count({ where: { bookingId: order.id } }), 1); assert.equal((await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "GLOBAL" } })).accepting, false);
  assert.equal((await commerce.confirmQuote(quote)).id, order.id); await assert.rejects(collectionQuote(), /paused/);
});
test("a GLOBAL pause holding its exclusive row lock wins before a waiting new collection inserts", async () => {
  const quote = await collectionQuote(), entered = latch(), release = latch();
  hooks.afterExclusive = async () => { entered.resolve(); await release.promise; };
  const pausing = decide("GLOBAL", false); await entered.promise;
  const confirming = assert.rejects(commerce.confirmQuote(quote), /paused/);
  try { await waitForControlLock(); assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0); }
  finally { release.resolve(); }
  await pausing; await confirming; assert.equal(await db.booking.count({ where: { id: `noah_${quote.id}` } }), 0);
});
test("a RIDE-only pause commits while an unrelated collection holds its control locks", async () => {
  const quote = await collectionQuote(), entered = latch(), release = latch(); hooks.afterShared = async () => { entered.resolve(); await release.promise; };
  const confirming = commerce.confirmQuote(quote); await entered.promise;
  try { await decide("RIDE", false); assert.equal((await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "RIDE" } })).accepting, false); }
  finally { release.resolve(); }
  assert.equal((await confirming).id, `noah_${quote.id}`);
});
test("concurrent operator CAS decisions produce one winning revision and exactly one private decision", async () => {
  const results = await Promise.allSettled([intake.updateServiceIntake(ids[3], { scope: "RIDE", accepting: false, expectedRevision: 0, reason: "Synthetic first operator review" }), intake.updateServiceIntake(ids[3], { scope: "RIDE", accepting: true, expectedRevision: 0, reason: "Synthetic second operator review" })]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1); assert.equal(results.filter(result => result.status === "rejected").length, 1);
  const row = await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "RIDE" } }); assert.equal(row.revision, 1);
  const decisions = await db.serviceIntakeDecision.findMany({ where: { scope: "RIDE" } }); assert.equal(decisions.length, 1); assert.equal(decisions[0].actorId, ids[3]); assert.equal(decisions[0].accepting, row.accepting);
});
test("failed private audit persistence rolls the control switch and revision back", async () => {
  hooks.failDecision = true;
  await assert.rejects(decide("GLOBAL", false));
  assert.deepEqual(await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "GLOBAL" } }), { scope: "GLOBAL", accepting: true, revision: 0 }); assert.equal(await db.serviceIntakeDecision.count(), 0);
});
test("missing control rows fail closed for new quotes and cannot authorize operator resumption", async () => {
  await db.serviceIntakeControl.delete({ where: { scope: "GLOBAL" } });
  try { await assert.rejects(collectionQuote(), /temporarily unavailable/); await assert.rejects(intake.updateServiceIntake(ids[3], { scope: "RIDE", accepting: true, expectedRevision: 0, reason: "Synthetic missing-control refusal" })); assert.equal((await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "RIDE" } })).revision, 0); assert.equal(await db.serviceIntakeDecision.count(), 0); }
  finally { await db.serviceIntakeControl.create({ data: { scope: "GLOBAL", accepting: true, revision: 0 } }); }
});
test("exact owned ride, parcel, collection and delivery retry during pause retain one booking each and enforce ownership", async () => {
  const collection = await collectionQuote(), delivery = await deliveryQuote(), ride = await rideQuote(), parcelFare = await parcelQuote();
  const originals = await Promise.all([commerce.confirmQuote(collection), commerce.confirmQuote(delivery), transport.confirmTransport(ride), transport.confirmTransport(parcelFare)]);
  await decide("GLOBAL", false);
  const repeated = await Promise.all([commerce.confirmQuote(collection), commerce.confirmQuote(delivery), transport.confirmTransport(ride), transport.confirmTransport(parcelFare)]);
  assert.deepEqual(repeated.map(row => row.id), originals.map(row => row.id)); assert.equal(await db.booking.count({ where: { id: { in: originals.map(row => row.id) } } }), 4);
  await assert.rejects(commerce.confirmQuote({ ...collection, userId: ids[4] }), /Order unavailable/); await assert.rejects(transport.confirmTransport({ ...ride, userId: ids[4] }), /Order closed/);
  assert.throws(() => commerce.verifyQuote(commerce.signQuote({ ...collection, expiresAt: Date.now() - 1 }), ids[0]), /expired/); assert.throws(() => transport.verifyTransport(transport.signTransport(ride), ids[4]), /another account/);
});
test("GLOBAL stop preserves settlement replay, private chat, verified collection and balanced completion accounting", async () => {
  const quote = await collectionQuote(), order = await commerce.confirmQuote(quote); await decide("GLOBAL", false);
  await markBookingPaid({ bookingId: order.id, mode: "demo", provider: "demo" }); const entries = await db.ledgerEntry.count({ where: { bookingId: order.id } }); assert.ok(entries > 0);
  await markBookingPaid({ bookingId: order.id, mode: "demo", provider: "demo" }); assert.equal(await db.ledgerEntry.count({ where: { bookingId: order.id } }), entries);
  const opened = await chat.POST(req("/api/chat", ids[0], "POST", { bookingId: order.id, kind: "CUSTOMER_MERCHANT" })); assert.ok([200, 201].includes(opened.status));
  const conversationId = (await opened.json()).conversation.id;
  const sent = await thread.POST(req(`/api/chat/${conversationId}`, ids[0], "POST", { body: "Please keep the existing collection ready.", clientMessageId: tag }), { params: Promise.resolve({ id: conversationId }) }); assert.equal(sent.status, 201);
  const history = await thread.GET(req(`/api/chat/${conversationId}`, ids[1]), { params: Promise.resolve({ id: conversationId }) }); assert.equal(history.status, 200); assert.ok((await history.json()).messages.some((message: { body: string }) => message.body === "Please keep the existing collection ready."));
  const privateRead = await bookingRoute.GET(req(`/api/bookings/${order.id}`, ids[0]), { params: Promise.resolve({ id: order.id }) }); assert.equal(privateRead.status, 200);
  await fulfilMerchantOrder(ids[1], order.id, "prepare"); await fulfilMerchantOrder(ids[1], order.id, "ready"); const ready = await db.booking.findUniqueOrThrow({ where: { id: order.id } });
  const handover = await collect.POST(req("/api/vendors/orders/collect", ids[1], "POST", { bookingId: order.id, code: ready.otpCode })); assert.equal(handover.status, 200); assert.equal((await db.booking.findUniqueOrThrow({ where: { id: order.id } })).status, "COMPLETED");
  assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: order.id }, _sum: { amountCents: true } }))._sum.amountCents, 0); assert.equal((await db.booking.findUniqueOrThrow({ where: { id: order.id } })).driverId, null);
});
test("GLOBAL stop leaves an already paid ride dispatch, pickup, completion and driver earnings usable", async () => {
  const fare = await rideQuote(), order = await transport.confirmTransport(fare); await markBookingPaid({ bookingId: order.id, mode: "demo", provider: "demo" }); await decide("GLOBAL", false);
  assert.equal((await act(order.id, "accept")).status, 200); const owned = await db.booking.findUniqueOrThrow({ where: { id: order.id } });
  assert.equal((await act(order.id, "start", owned.otpCode!)).status, 200);
  await db.driver.update({ where: { id: driverId }, data: { currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
  assert.equal((await act(order.id, "arrive")).status, 200); assert.equal((await act(order.id, "complete")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: order.id } })).status, "COMPLETED"); assert.ok(await db.ledgerEntry.count({ where: { bookingId: order.id, account: "DRIVER", driverId, amountCents: { lt: 0 } } })); assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: order.id }, _sum: { amountCents: true } }))._sum.amountCents, 0);
});
test("both intake tables deny direct browser reads/writes even after accidental CRUD grants", async () => {
  await decide("RIDE", false);
  const client = new pg.Client({ connectionString: target.toString() }), role = `qa_intake_${randomUUID().replaceAll("-", "")}`; await client.connect();
  try {
    for (const table of ["ServiceIntakeControl", "ServiceIntakeDecision"]) {
      const posture = await client.query("SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass", [`public.\"${table}\"`]); assert.equal(posture.rows[0].relrowsecurity, true);
      const grants = await client.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') AND has_table_privilege(oid,$1,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')", [`public.\"${table}\"`]); assert.deepEqual(grants.rows, []);
    }
    await client.query("BEGIN"); await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`); await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`); await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON "ServiceIntakeControl","ServiceIntakeDecision" TO "${role}"`); await client.query(`SET LOCAL ROLE "${role}"`);
    for (const table of ["ServiceIntakeControl", "ServiceIntakeDecision"]) assert.deepEqual((await client.query(`SELECT * FROM "${table}"`)).rows, []);
    assert.equal((await client.query('UPDATE "ServiceIntakeControl" SET accepting=true')).rowCount, 0);
    await client.query("SAVEPOINT denied"); await assert.rejects(client.query('INSERT INTO "ServiceIntakeDecision"(id,scope,"actorId",reason,revision,"previousAccepting",accepting) VALUES($1,\'RIDE\',$2,\'forged decision\',999,false,true)', [`forged-${tag}`, ids[0]]), error => (error as { code?: string }).code === "42501"); await client.query("ROLLBACK TO SAVEPOINT denied");
  } finally { await client.query("ROLLBACK"); await client.end(); }
});
test("actual operator API denies customers, merchants and drivers without exposing private decisions", async () => {
  await decide("GLOBAL", false);
  for (const actor of [undefined, ids[0], ids[1], ids[2]]) { const response = await admin.GET(req("/api/admin/service-intake", actor)); assert.ok([401, 403].includes(response.status)); assert.ok(!(await response.text()).includes("Synthetic GLOBAL intake decision")); }
  const response = await admin.GET(req("/api/admin/service-intake", ids[3])); assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /no-store/); assert.equal((await response.json()).controls.find((control: { scope: string }) => control.scope === "GLOBAL").latestDecision.actorId, ids[3]);
});
