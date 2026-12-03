import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { after, before, beforeEach, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

// Actual handlers, transactions, row constraints and competing advisory locks.
// Identity headers are permitted only by the isolated local test configuration.
// No external auth, maps, payment provider or staging acceptance is claimed.
const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_recovery_no_provider_calls", NOAH_QUOTE_SECRET: "synthetic-local-recovery-independent-secret" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const pool = new Pool({ connectionString: target.toString(), max: 3 });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
globals.prisma = db;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Unexpected external request in isolated recovery acceptance"); };
const customer = await import("../../app/api/transport/recovery/route");
const admin = await import("../../app/api/admin/transport-recovery/route");
const confirm = await import("../../app/api/transport/confirm/route");
const recovery = await import("../../lib/transport-recovery");
const { signTransport } = await import("../../lib/transport");
const { resetRateLimits } = await import("../../lib/rate-limit");
const tag = randomUUID();
const owner = `recovery-owner-${tag}`, stranger = `recovery-stranger-${tag}`, operator = `recovery-admin-${tag}`, driver = `recovery-driver-${tag}`;
const actors = [owner, stranger, operator, driver];
const quotes: string[] = [];
const reason = "Reviewed the interrupted original request against authoritative records.";
const pickup = { address: "Synthetic isolated pickup", lat: -25.64, lng: 28.14 };
const dropoff = { address: "Synthetic isolated destination", lat: -25.66, lng: 28.18 };
function quote() {
  const id = randomUUID(); quotes.push(id);
  return { kind: "transport" as const, id, userId: owner, expiresAt: Date.now() + 600000, service: "RIDE" as const, productId: "go", pickup, dropoff, route: { distanceKm: 6, durationMin: 12, geometry: { type: "LineString" as const, coordinates: [[28.14, -25.64], [28.18, -25.66]] as [number, number][] } }, totalCents: 10000, testMode: true, availableDrivers: 1 };
}
function req(actor?: string, body?: unknown, query = "", origin = "http://127.0.0.1") {
  return new Request(`http://127.0.0.1/api/transport/recovery${query}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", origin, ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function requestReview(quoteId: string, actor = owner) {
  const response = await customer.POST(req(actor, { quoteId }));
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
async function resolve(requestId: string, actor = operator, why = reason) {
  return admin.POST(req(actor, { requestId, reason: why, confirmed: true }));
}
async function read(quoteId: string, actor = owner) { return customer.GET(req(actor, undefined, `?quoteId=${quoteId}`)); }
async function confirmQuote(q: ReturnType<typeof quote>) { return confirm.POST(req(owner, { token: signTransport(q), confirmed: true })); }

before(async () => {
  await db.user.createMany({ data: actors.map(id => ({ id, email: `${id}@example.invalid`, phone: id, name: "Synthetic recovery QA", role: id === operator ? "ADMIN" : id === driver ? "DRIVER" : "USER" })) });
  await db.driver.create({ data: { userId: driver, vehicle: "Synthetic QA vehicle", rideProduct: "go", approvalStatus: "APPROVED", status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } });
});
beforeEach(async () => { resetRateLimits(); globals.prisma = db; await db.rateLimitCounter.deleteMany({ where: { key: { contains: tag } } }); });
after(async () => {
  globalThis.fetch = originalFetch; globals.prisma = previous;
  try {
    // Scoped cleanup on the explicitly selected disposable database only.
    // The transaction takes exclusive table locks, temporarily disables the
    // two immutability guards, deletes only this run and reenables before commit.
    await db.$transaction(async tx => {
      await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryDecision" DISABLE TRIGGER transport_recovery_decision_immutable');
      await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryRequest" DISABLE TRIGGER transport_recovery_request_durable');
      await tx.transportRecoveryDecision.deleteMany({ where: { userId: { in: actors } } });
      await tx.transportRecoveryRequest.deleteMany({ where: { userId: { in: actors } } });
      await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryRequest" ENABLE TRIGGER transport_recovery_request_durable');
      await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryDecision" ENABLE TRIGGER transport_recovery_decision_immutable');
    });
    await db.conversation.deleteMany({ where: { bookingId: { in: quotes.map(id => `trip_${id}`) } } });
    await db.booking.deleteMany({ where: { id: { in: quotes.map(id => `trip_${id}`) } } });
    await db.driver.deleteMany({ where: { userId: driver } });
    await db.user.deleteMany({ where: { id: { in: actors } } });
    await db.rateLimitCounter.deleteMany({ where: { key: { contains: tag } } });
    assert.equal(await db.transportRecoveryRequest.count({ where: { userId: { in: actors } } }), 0);
  } finally { await pool.end(); await db.$disconnect(); }
});

test("owner-bound requests are idempotent and expose neither another owner's request nor operator audit", async () => {
  const q = quote();
  assert.equal((await read(q.id)).status, 200);
  assert.equal((await (await read(q.id)).json()).state, "NOT_REQUESTED");
  const first = await requestReview(q.id);
  const repeated = await requestReview(q.id);
  assert.equal(first.state, "PENDING_REVIEW"); assert.equal(repeated.requestId, first.requestId);
  assert.equal((await (await read(q.id, stranger)).json()).state, "NOT_REQUESTED");
  assert.equal((await resolve(first.requestId)).status, 200);
  const result = await (await read(q.id)).json();
  assert.equal(result.state, "DEFINITIVELY_NOT_CREATED"); assert.ok(result.resolutionId); assert.ok(result.resolvedAt);
  for (const privateKey of ["actorId", "reason", "userId", "customer"]) assert.equal(result[privateKey], undefined);
  assert.equal((await (await read(q.id, stranger)).json()).state, "NOT_REQUESTED");
  assert.equal((await confirmQuote(q)).status, 409);
  assert.equal((await (await confirmQuote(q)).json()).code, "confirmation_resolution_required");
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), 0);
});

test("a different customer's fence cannot poison the signed owner's booking", async () => {
  const q = quote(), otherRequest = await requestReview(q.id, stranger);
  assert.equal((await resolve(otherRequest.requestId)).status, 200);
  const booked = await confirmQuote(q);
  assert.equal(booked.status, 200, await booked.clone().text());
  const owned = await (await read(q.id)).json(); assert.equal(owned.state, "BOOKED");
  const other = await (await read(q.id, stranger)).json();
  assert.equal(other.state, "DEFINITIVELY_NOT_CREATED"); assert.equal(other.booking, undefined);
});

for (const status of ["PENDING", "CANCELLED", "COMPLETED"] as const) test(`existing ${status} booking and payment are preserved by operator review`, async () => {
  const q = quote(), pending = await requestReview(q.id);
  await db.booking.create({ data: { id: `trip_${q.id}`, userId: owner, type: "RIDE", total: 100, totalCents: 10000, currency: "zar", status, paymentStatus: "PAID", pickup, dropoff, aiAgentLog: { testMode: true } } });
  const before = await db.booking.findUniqueOrThrow({ where: { id: `trip_${q.id}` } });
  const resolved = await resolve(pending.requestId);
  assert.equal(resolved.status, 200);
  const body = await resolved.json(); assert.equal(body.state, "BOOKED"); assert.equal(body.requestId, pending.requestId); assert.equal(body.booking.id, before.id);
  assert.deepEqual(await db.booking.findUniqueOrThrow({ where: { id: before.id } }), before);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId: before.id } }), 0);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: before.id } }), 0);
});

async function waitForAdvisoryWaiters(number: number) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const result = await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND lower(wait_event)='advisory'");
    if (result.rows[0].n >= number) return;
    await new Promise(done => setTimeout(done, 10));
  }
  assert.fail(`Did not observe ${number} actual advisory-lock waiters`);
}
for (const first of ["confirmation", "resolution"] as const) test(`real concurrent ${first} wins the original-reference lock with no contradictory outcome`, async () => {
  const q = quote(), pending = await requestReview(q.id);
  const holder = await pool.connect();
  await holder.query("BEGIN"); await holder.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`trip_${q.id}`]);
  let confirming!: Promise<Response>, resolving!: Promise<Response>;
  try {
    if (first === "confirmation") confirming = confirmQuote(q); else resolving = resolve(pending.requestId);
    await waitForAdvisoryWaiters(1);
    if (first === "confirmation") resolving = resolve(pending.requestId); else confirming = confirmQuote(q);
    await waitForAdvisoryWaiters(2);
  } finally { await holder.query("COMMIT"); holder.release(); }
  const [confirmation, resolution] = await Promise.all([confirming, resolving]);
  assert.equal(resolution.status, 200, await resolution.clone().text());
  const resolved = await resolution.json();
  if (first === "confirmation") { assert.equal(confirmation.status, 200); assert.equal(resolved.state, "BOOKED"); }
  else { assert.equal(confirmation.status, 409); assert.equal((await confirmation.json()).code, "confirmation_resolution_required"); assert.equal(resolved.state, "DEFINITIVELY_NOT_CREATED"); }
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), first === "confirmation" ? 1 : 0);
  assert.equal(await db.transportRecoveryDecision.count({ where: { requestId: pending.requestId } }), 1);
});

test("unauthenticated, wrong-role and cross-origin actions cannot create or resolve claims", async () => {
  const q = quote();
  assert.equal((await customer.POST(req(undefined, { quoteId: q.id }))).status, 401);
  assert.equal((await customer.POST(req(owner, { quoteId: q.id }, "", "https://untrusted.invalid"))).status, 403);
  assert.equal((await customer.POST(req(owner, { quoteId: q.id, userId: stranger }))).status, 400);
  const pending = await requestReview(q.id);
  assert.ok([401, 403].includes((await resolve(pending.requestId, owner)).status));
  assert.equal((await admin.POST(req(operator, { requestId: pending.requestId, reason, confirmed: true }, "", "https://untrusted.invalid"))).status, 403);
  assert.equal((await admin.POST(req(operator, { requestId: pending.requestId, reason, confirmed: false }))).status, 400);
  assert.equal((await resolve(pending.requestId, operator, "tiny")).status, 400);
  process.env.ADMIN_REQUIRE_AUTH = "false";
  try { assert.equal((await admin.POST(req(undefined, { requestId: pending.requestId, reason, confirmed: true }))).status, 403); }
  finally { process.env.ADMIN_REQUIRE_AUTH = "true"; }
  assert.equal(await db.transportRecoveryDecision.count({ where: { requestId: pending.requestId } }), 0);
});

test("operator authority is rechecked after obtaining the contested original-reference lock", async () => {
  const q = quote(), pending = await requestReview(q.id);
  const holder = await pool.connect(); await holder.query("BEGIN");
  await holder.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`trip_${q.id}`]);
  const resolving = resolve(pending.requestId);
  try { await waitForAdvisoryWaiters(1); await db.user.update({ where: { id: operator }, data: { role: "USER" } }); }
  finally { await holder.query("COMMIT"); holder.release(); }
  try { assert.equal((await resolving).status, 403); assert.equal(await db.transportRecoveryDecision.count({ where: { requestId: pending.requestId } }), 0); }
  finally { await db.user.update({ where: { id: operator }, data: { role: "ADMIN" } }); }
});

test("failure after audit insertion rolls back both audit and fence", async () => {
  const q = quote(), pending = await requestReview(q.id);
  globals.prisma = new Proxy(db, { get(target, property) {
    if (property === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>, options: { maxWait?: number; timeout?: number }) => target.$transaction(tx => work(new Proxy(tx, { get(transaction, key) {
      if (key === "transportRecoveryRequest") return new Proxy(transaction.transportRecoveryRequest, { get(delegate, method) {
        if (method === "update") return async () => { throw new Error("Synthetic failure after actual audit insert"); };
        const value = Reflect.get(delegate, method); return typeof value === "function" ? value.bind(delegate) : value;
      } });
      const value = Reflect.get(transaction, key); return typeof value === "function" ? value.bind(transaction) : value;
    } })), options);
    const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
  } });
  try { assert.equal((await resolve(pending.requestId)).status, 503); } finally { globals.prisma = db; }
  assert.equal(await db.transportRecoveryDecision.count({ where: { requestId: pending.requestId } }), 0);
  assert.equal((await db.transportRecoveryRequest.findUniqueOrThrow({ where: { id: pending.requestId } })).status, "OPEN");
  assert.equal((await confirmQuote(q)).status, 200, "Failed decision cannot leave a hidden fence");
});

test("replay returns the same audit; changed reason, direct audit mutation and fence reopening are rejected", async () => {
  const q = quote(), pending = await requestReview(q.id);
  const first = await (await resolve(pending.requestId)).json();
  const again = await (await resolve(pending.requestId)).json();
  assert.equal(again.resolutionId, first.resolutionId);
  assert.equal((await resolve(pending.requestId, operator, "A different reason must not overwrite the original decision.")).status, 409);
  const audit = await db.transportRecoveryDecision.findUniqueOrThrow({ where: { requestId: pending.requestId } });
  await assert.rejects(db.transportRecoveryDecision.update({ where: { id: audit.id }, data: { reason: "Attempted synthetic tampering" } }), error => databaseGuard(error, "Transport recovery decisions are immutable"));
  await assert.rejects(db.transportRecoveryDecision.delete({ where: { id: audit.id } }), error => databaseGuard(error, "Transport recovery decisions are immutable"));
  await assert.rejects(db.transportRecoveryRequest.update({ where: { id: pending.requestId }, data: { status: "OPEN" } }), error => databaseGuard(error, "Transport recovery ownership and resolved state are immutable"));
  await assert.rejects(db.transportRecoveryRequest.update({ where: { id: pending.requestId }, data: { userId: stranger } }), error => databaseGuard(error, "Transport recovery ownership and resolved state are immutable"));
  await assert.rejects(db.transportRecoveryRequest.delete({ where: { id: pending.requestId } }), error => databaseGuard(error, "Resolved transport recovery references must be retained"));
  assert.deepEqual(await db.transportRecoveryDecision.findUniqueOrThrow({ where: { id: audit.id } }), audit);
});

test("new recovery tables enable RLS and expose no browser-role privileges", async () => {
  const tables = await db.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('"TransportRecoveryRequest"'::regclass, '"TransportRecoveryDecision"'::regclass)`;
  assert.equal(tables.length, 2); assert.ok(tables.every(row => row.relrowsecurity));
  const grants = await db.$queryRaw<{ grantee: string }[]>`SELECT grantee FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('TransportRecoveryRequest','TransportRecoveryDecision') AND grantee IN ('PUBLIC','anon','authenticated')`;
  assert.equal(grants.length, 0);
});

async function injectCorruption(work: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  // Explicitly simulate preexisting damaged state inside this disposable DB;
  // normal SQL/API writers are separately proven unable to make these changes.
  await db.$transaction(async tx => {
    await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryDecision" DISABLE TRIGGER transport_recovery_decision_immutable');
    await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryRequest" DISABLE TRIGGER transport_recovery_request_durable');
    await work(tx);
    await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryRequest" ENABLE TRIGGER transport_recovery_request_durable');
    await tx.$executeRawUnsafe('ALTER TABLE "TransportRecoveryDecision" ENABLE TRIGGER transport_recovery_decision_immutable');
  });
}
for (const corruption of ["missing-audit", "open-with-decision", "booked-without-booking"] as const) test(`damaged ${corruption} state never unlocks or silently rewrites an original decision`, async () => {
  const q = quote(), pending = await requestReview(q.id);
  if (corruption === "booked-without-booking") {
    await injectCorruption(tx => tx.transportRecoveryRequest.update({ where: { id: pending.requestId }, data: { status: "BOOKED" } }));
  } else {
    assert.equal((await resolve(pending.requestId)).status, 200);
    await injectCorruption(tx => corruption === "missing-audit"
      ? tx.transportRecoveryDecision.deleteMany({ where: { requestId: pending.requestId } })
      : tx.transportRecoveryRequest.update({ where: { id: pending.requestId }, data: { status: "OPEN" } }));
  }
  assert.equal((await read(q.id)).status, 503);
  assert.equal((await resolve(pending.requestId)).status, 503);
  assert.equal((await confirmQuote(q)).status, 409);
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), 0);
});

test("paused service intake does not prevent recovering or safely fencing an original request", async () => {
  const q = quote(), pending = await requestReview(q.id);
  const previous = await db.serviceIntakeControl.findUniqueOrThrow({ where: { scope: "GLOBAL" } });
  await db.serviceIntakeControl.update({ where: { scope: "GLOBAL" }, data: { accepting: false } });
  try {
    const response = await resolve(pending.requestId); assert.equal(response.status, 200);
    assert.equal((await (await read(q.id)).json()).state, "DEFINITIVELY_NOT_CREATED");
    assert.equal((await confirmQuote(q)).status, 409);
    assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), 0);
  } finally { await db.serviceIntakeControl.update({ where: { scope: "GLOBAL" }, data: { accepting: previous.accepting } }); }
});


function databaseGuard(error: unknown, message: string) {
  assert.ok(error instanceof Error, "Expected the actual PostgreSQL guard failure");
  const detail = inspect(error, { depth: 8 });
  assert.match(detail, /23514/, "Expected PostgreSQL check-violation SQLSTATE, not client validation");
  assert.ok(detail.includes(message), `Expected specific database guard: ${message}; received ${detail}`);
  return true;
}
const bookingGuard = (error: unknown) => databaseGuard(error, "Original transport reference is closed; check its recorded resolution");

function legacyInsert(q: ReturnType<typeof quote>) {
  // Deliberately bypass current confirmTransport to model an old deployment
  // writing the same database during rollout/rollback.
  return db.booking.create({ data: { id: `trip_${q.id}`, userId: q.userId, type: "RIDE", total: 100, totalCents: q.totalCents, currency: "zar", pickup, dropoff, aiAgentLog: { testMode: true, source: "synthetic-legacy-writer" } } });
}

test("legacy app writer cannot create an original trip after a durable operator fence", async () => {
  const q = quote(), pending = await requestReview(q.id);
  assert.equal((await resolve(pending.requestId)).status, 200);
  await assert.rejects(legacyInsert(q), bookingGuard);
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), 0);
  assert.equal((await (await read(q.id)).json()).state, "DEFINITIVELY_NOT_CREATED");
});

test("database fence remains owner-bound for a legacy app writer", async () => {
  const q = quote(), pending = await requestReview(q.id, stranger);
  assert.equal((await resolve(pending.requestId)).status, 200);
  const created = await legacyInsert(q);
  assert.equal(created.userId, owner);
  assert.equal((await (await read(q.id, stranger)).json()).booking, undefined);
});

for (const first of ["legacy-insert", "resolution"] as const) test(`database guard serializes concurrent ${first} first without an old-version bypass`, async () => {
  const q = quote(), pending = await requestReview(q.id);
  const holder = await pool.connect();
  await holder.query("BEGIN"); await holder.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`trip_${q.id}`]);
  let inserting!: Promise<{ created: true } | { created: false; error: unknown }>, resolving!: Promise<Response>;
  const startInsert = () => legacyInsert(q).then(() => ({ created: true as const }), error => ({ created: false as const, error }));
  try {
    if (first === "legacy-insert") inserting = startInsert(); else resolving = resolve(pending.requestId);
    await waitForAdvisoryWaiters(1);
    if (first === "legacy-insert") resolving = resolve(pending.requestId); else inserting = startInsert();
    await waitForAdvisoryWaiters(2);
  } finally { await holder.query("COMMIT"); holder.release(); }
  const [insert, resolution] = await Promise.all([inserting, resolving]);
  assert.equal(resolution.status, 200, await resolution.clone().text());
  const outcome = await resolution.json();
  assert.equal(insert.created, first === "legacy-insert");
  if (!insert.created) bookingGuard(insert.error);
  assert.equal(outcome.state, first === "legacy-insert" ? "BOOKED" : "DEFINITIVELY_NOT_CREATED");
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), first === "legacy-insert" ? 1 : 0);
});

test("a damaged resolved reference cannot be bypassed by a legacy app insert", async () => {
  const q = quote(), pending = await requestReview(q.id);
  await injectCorruption(tx => tx.transportRecoveryRequest.update({ where: { id: pending.requestId }, data: { status: "BOOKED" } }));
  await assert.rejects(legacyInsert(q), bookingGuard);
  assert.equal(await db.booking.count({ where: { id: `trip_${q.id}` } }), 0);
});

test("booking type or identity-changing updates cannot bypass the durable database fence", async () => {
  const closed = quote(), pending = await requestReview(closed.id);
  assert.equal((await resolve(pending.requestId)).status, 200);
  await assert.rejects(db.booking.create({ data: { id: `trip_${closed.id}`, userId: owner, type: "GROCERY", total: 100, totalCents: 10000, currency: "zar", aiAgentLog: { testMode: true } } }), bookingGuard);
  const other = quote(); const original = await legacyInsert(other);
  await assert.rejects(db.booking.update({ where: { id: original.id }, data: { id: `trip_${closed.id}` } }), bookingGuard);
  const foreign = await legacyInsert({ ...closed, userId: stranger });
  await assert.rejects(db.booking.update({ where: { id: foreign.id }, data: { userId: owner } }), bookingGuard);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: foreign.id } })).userId, stranger);
});

test("database guard preserves ordinary status and payment updates on an existing resolved booking", async () => {
  const q = quote(), pending = await requestReview(q.id);
  const created = await legacyInsert(q);
  assert.equal((await resolve(pending.requestId)).status, 200);
  const updated = await db.booking.update({ where: { id: created.id }, data: { status: "CANCELLED", paymentStatus: "FAILED" } });
  assert.equal(updated.status, "CANCELLED"); assert.equal(updated.paymentStatus, "FAILED");
  assert.equal((await (await read(q.id)).json()).state, "BOOKED");
});
test("open-review quota is owner-scoped, bounded and does not reject idempotent existing requests", async () => {
  const count = await db.transportRecoveryRequest.count({ where: { userId: owner, status: "OPEN" } });
  const added = Array.from({ length: recovery.TRANSPORT_RECOVERY_OPEN_LIMIT - count }, () => quote());
  await db.transportRecoveryRequest.createMany({ data: added.map(q => ({ userId: owner, quoteId: q.id })) });
  const last = quote(); assert.equal((await customer.POST(req(owner, { quoteId: last.id }))).status, 429);
  assert.equal(await db.transportRecoveryRequest.count({ where: { userId: owner, status: "OPEN" } }), 25);
  const existing = await db.transportRecoveryRequest.findFirstOrThrow({ where: { userId: owner, status: "OPEN" } });
  assert.equal((await requestReview(existing.quoteId)).requestId, existing.id);
  assert.equal((await requestReview(last.id, stranger)).state, "PENDING_REVIEW");
});
