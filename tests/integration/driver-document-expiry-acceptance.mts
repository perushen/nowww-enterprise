import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const destination = assertIntegrationDatabaseTarget();
const savedEnv = Object.fromEntries(["NODE_ENV", "ENTERPRISE_DEMO", "ADMIN_REQUIRE_AUTH", "VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED"].map(key => [key, process.env[key]]));
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED: "false" });
delete process.env.VERCEL_ENV;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: unknown; nowwwOnboardingStorage?: unknown };
const previousDb = globals.prisma, previousStorage = globals.nowwwOnboardingStorage;
const userIds: string[] = [], bookingIds: string[] = [];
const stored = new Set<string>();
let afterReviewWrite: (() => Promise<void>) | undefined;
let onAvailabilityLock: (() => void) | undefined;
let failReviewAudit = false;
let failAlertOutbox = false;
const cursorName = "driver_document_expiry_cursor";
const initialCursor = await db.opsHeartbeat.findUnique({ where: { name: cursorName } });

function wrap(tx: Prisma.TransactionClient) {
  return new Proxy(tx, { get(target, key) {
    const model = Reflect.get(target, key);
    if (["driver", "onboardingDocument", "documentExpiryReview", "notificationDelivery"].includes(String(key))) return new Proxy(model, { get(delegate, method) {
      const value = Reflect.get(delegate, method);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        const input = args[0] as { data?: { status?: string; expiryDecision?: string; approvalUpdatedAt?: Date } };
        if (key === "driver" && method === "updateMany" && (input.data?.status || input.data?.approvalUpdatedAt) && onAvailabilityLock) {
          const reached = onAvailabilityLock; onAvailabilityLock = undefined; reached();
        }
        if (key === "documentExpiryReview" && method === "create" && failReviewAudit) throw new Error("Injected isolated document expiry audit failure");
        if (key === "notificationDelivery" && method === "createMany" && failAlertOutbox) throw new Error("Injected isolated expiry outbox failure");
        const result = await value.apply(delegate, args);
        if (key === "onboardingDocument" && method === "updateMany" && input.data?.expiryDecision && afterReviewWrite) {
          const pause = afterReviewWrite; afterReviewWrite = undefined; await pause();
        }
        return result;
      };
    } });
    return typeof model === "function" ? model.bind(target) : model;
  } });
}
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => db.$transaction(tx => work(wrap(tx)), { timeout: 15000 });
  const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
} });
// Auth headers and storage are controlled fixtures. Persistence, transactions,
// route authorization and row locks below use the real isolated PostgreSQL.
globals.nowwwOnboardingStorage = async () => ({
  exists: async (path: string) => stored.has(path),
  signedReadUrl: async (path: string) => stored.has(path) ? `https://storage.example.invalid/fixture?document=${encodeURIComponent(path)}` : null,
});
const reviews = await import("../../app/api/admin/approvals/documents/route");
const uploads = await import("../../app/api/onboarding/documents/route");
const me = await import("../../app/api/drivers/me/route");
const jobs = await import("../../app/api/drivers/jobs/route");
const approvals = await import("../../app/api/admin/approvals/route");
const { resetRateLimits } = await import("../../lib/rate-limit");
const { queueDriverDocumentExpiryAlerts } = await import("../../lib/driver-document-expiry-alerts");

async function cleanup() {
  await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
  await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
  await db.driver.deleteMany({ where: { userId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.rateLimitCounter.deleteMany({ where: { OR: userIds.map(id => ({ key: { contains: id } })) } });
  bookingIds.length = 0; userIds.length = 0; stored.clear();
}
after(async () => {
  afterReviewWrite = undefined; onAvailabilityLock = undefined; failReviewAudit = false;
  try {
    await cleanup();
    if (initialCursor) await db.opsHeartbeat.upsert({ where: { name: cursorName }, create: { name: cursorName, ranAt: initialCursor.ranAt, detail: initialCursor.detail as Prisma.InputJsonValue }, update: { ranAt: initialCursor.ranAt, detail: initialCursor.detail as Prisma.InputJsonValue } });
    else await db.opsHeartbeat.deleteMany({ where: { name: cursorName } });
  } finally {
    globals.prisma = previousDb; globals.nowwwOnboardingStorage = previousStorage;
    for (const [key, value] of Object.entries(savedEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db.$disconnect();
  }
});

const pickup = { address: "Synthetic expiry acceptance pickup", lat: -33.92, lng: 18.42 };
const dropoff = { address: "Synthetic expiry acceptance destination", lat: -33.93, lng: 18.45 };
async function fixture() {
  afterReviewWrite = undefined; onAvailabilityLock = undefined; failReviewAudit = false;
  process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED = "false"; resetRateLimits(); await cleanup();
  const id = randomUUID();
  const users = await Promise.all((["ADMIN", "DRIVER", "USER", "DRIVER"] as const).map((role, i) => db.user.create({ data: {
    id: `expiry-ci-${id}-${i}`, supabaseId: randomUUID(), role, name: `Synthetic expiry CI ${role}`, email: `${id}-${i}@example.invalid`, phone: `expiry-ci-${id}-${i}`,
  } })));
  userIds.push(...users.map(user => user.id));
  const driver = await db.driver.create({ data: { userId: users[1].id, vehicle: "Synthetic Toyota CI123", plate: "CI123", vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleColour: "White", vehicleYear: 2020, rideProduct: "go", approvalStatus: "APPROVED", status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(), locationAccuracy: 10 } });
  return { admin: users[0], actor: users[1], customer: users[2], stranger: users[3], driver };
}
async function document(userId: string, kind = "license", declaredExpiryDate: string | null = null) {
  const owner = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const storagePath = `${owner.supabaseId}/${kind}/${randomUUID()}.jpg`; stored.add(storagePath);
  return db.onboardingDocument.create({ data: { userId, kind, storagePath, sizeBytes: 2048, contentType: "image/jpeg", declaredExpiryDate: declaredExpiryDate ? new Date(`${declaredExpiryDate}T00:00:00Z`) : null } });
}
async function booking(userId: string) {
  const row = await db.booking.create({ data: { userId, type: "RIDE", status: "PENDING", paymentStatus: "PAID", total: 100, totalCents: 10000, currency: "zar", paymentProvider: "synthetic-ci-only", paidAt: new Date(), dispatchReady: true, fulfillment: "delivery", pickup, dropoff, otpCode: "123456", aiAgentLog: { productId: "go", transportCents: 10000, testMode: true } } });
  bookingIds.push(row.id); return row;
}
function request(userId: string, path: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json", "x-nowww-user-id": userId }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const review = (adminId: string, driverId: string, documentId: string, expectedVersion = 0, decision = "VERIFIED", expiryDate: unknown = decision === "VERIFIED" ? "2099-12-31" : undefined) => reviews.POST(request(adminId, "/api/admin/approvals/documents", "POST", { actor: "DRIVER", id: driverId, documentId, decision, ...(expiryDate === undefined ? {} : { expiryDate }), expectedVersion, reason: "Synthetic operator inspected printed expiry date" }));
const goOnline = (userId: string) => me.PATCH(request(userId, "/api/drivers/me", "PATCH", { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, accuracy: 10 }));
const action = (userId: string, bookingId: string, action: string, otp?: string) => jobs.POST(request(userId, "/api/drivers/jobs", "POST", { bookingId, action, otp }));
function latch() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }

test("PostgreSQL operator review is exact-owner, role-scoped, versioned and reasoned", async () => {
  const { admin, actor, stranger, driver } = await fixture();
  const own = await document(actor.id), foreign = await document(stranger.id);
  assert.equal((await review(actor.id, driver.id, own.id)).status, 401, "existing admin guard refuses the applicant's local fixture session");
  assert.equal((await review(admin.id, driver.id, foreign.id)).status, 404);
  assert.equal((await review(admin.id, driver.id, own.id, 0, "VERIFIED", "2026-02-29")).status, 400);
  assert.equal((await reviews.POST(request(admin.id, "/api/admin/approvals/documents", "POST", { actor: "DRIVER", id: driver.id, documentId: own.id, decision: "VERIFIED", expiryDate: "2099-12-31", expectedVersion: 0, reason: "short" }))).status, 400);
  const response = await review(admin.id, driver.id, own.id);
  assert.equal(response.status, 200);
  const saved = await db.onboardingDocument.findUniqueOrThrow({ where: { id: own.id } });
  assert.equal(saved.expiryDecision, "VERIFIED"); assert.equal(saved.expiryReviewVersion, 1); assert.equal(saved.expiryReviewedById, admin.id);
  assert.equal(saved.verifiedExpiryDate?.toISOString(), "2099-12-31T00:00:00.000Z");
  const audit = await db.documentExpiryReview.findMany({ where: { documentId: own.id } });
  assert.equal(audit.length, 1); assert.equal(audit[0].actorId, admin.id); assert.equal(audit[0].previousDate, null); assert.equal(audit[0].version, 1);
  assert.equal(await db.documentExpiryReview.count({ where: { documentId: foreign.id } }), 0);
});

test("PostgreSQL concurrent stale operator reviews commit exactly one version and one audit", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  const responses = await Promise.all([review(admin.id, driver.id, doc.id), review(admin.id, driver.id, doc.id, 0, "REJECTED", undefined)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  assert.equal((await db.onboardingDocument.findUniqueOrThrow({ where: { id: doc.id } })).expiryReviewVersion, 1);
  assert.equal(await db.documentExpiryReview.count({ where: { documentId: doc.id } }), 1);
});

test("PostgreSQL audit persistence failure rolls back the operator decision and version", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  failReviewAudit = true;
  try { assert.equal((await review(admin.id, driver.id, doc.id)).status, 500); } finally { failReviewAudit = false; }
  const unchanged = await db.onboardingDocument.findUniqueOrThrow({ where: { id: doc.id } });
  assert.equal(unchanged.expiryDecision, null); assert.equal(unchanged.verifiedExpiryDate, null); assert.equal(unchanged.expiryReviewVersion, 0);
  assert.equal(await db.documentExpiryReview.count({ where: { documentId: doc.id } }), 0);
});

test("PostgreSQL signing a document link does not verify its expiry", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  const response = await reviews.GET(request(admin.id, `/api/admin/approvals/documents?actor=DRIVER&id=${driver.id}`));
  assert.equal(response.status, 200);
  const saved = await db.onboardingDocument.findUniqueOrThrow({ where: { id: doc.id } });
  assert.ok(saved.reviewedAt); assert.equal(saved.expiryDecision, null); assert.equal(saved.expiryReviewedAt, null); assert.equal(saved.expiryReviewVersion, 0);
  assert.equal(await db.documentExpiryReview.count({ where: { documentId: doc.id } }), 0);
});

test("PostgreSQL upload cannot self-verify and replay cannot overwrite reviewed expiry metadata", async () => {
  const { admin, actor, driver } = await fixture();
  const path = `${actor.supabaseId}/license/${randomUUID()}.jpg`; stored.add(path);
  const body = { kind: "license", contentType: "image/jpeg", sizeBytes: 2048, storagePath: path, declaredExpiryDate: "2098-12-31", verifiedExpiryDate: "2099-12-31", expiryDecision: "VERIFIED", expiryReviewVersion: 99, expiryReviewedById: actor.id, expiryReviewedAt: new Date().toISOString() };
  assert.equal((await uploads.POST(request(actor.id, "/api/onboarding/documents", "POST", body))).status, 201);
  let row = await db.onboardingDocument.findUniqueOrThrow({ where: { storagePath: path } });
  assert.equal(row.expiryDecision, null); assert.equal(row.expiryReviewedAt, null); assert.equal(row.verifiedExpiryDate, null); assert.equal(row.expiryReviewVersion, 0);
  assert.equal((await review(admin.id, driver.id, row.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  assert.equal((await uploads.POST(request(actor.id, "/api/onboarding/documents", "POST", { ...body, declaredExpiryDate: "2099-12-31" }))).status, 200);
  row = await db.onboardingDocument.findUniqueOrThrow({ where: { storagePath: path } });
  assert.equal(row.declaredExpiryDate?.toISOString(), "2098-12-31T00:00:00.000Z");
  assert.equal(row.verifiedExpiryDate?.toISOString(), "2000-01-01T00:00:00.000Z"); assert.equal(row.expiryReviewVersion, 1);
  const replacement = `${actor.supabaseId}/license/${randomUUID()}.jpg`; stored.add(replacement);
  assert.equal((await uploads.POST(request(actor.id, "/api/onboarding/documents", "POST", { ...body, storagePath: replacement }))).status, 201);
  const list = await uploads.GET(request(actor.id, "/api/onboarding/documents")); const data = await list.json();
  assert.equal(data.documentExpiry.state, "EXPIRED"); assert.equal(data.documentExpiry.canReceiveNewJobs, false);
  assert.equal(data.documentExpiry.documents[0].pendingReplacement, true);
  assert.equal(JSON.stringify(data).includes(actor.supabaseId!), false, "private storage paths do not escape list projections");
});

test("PostgreSQL strict unknown blocks online and claim; legacy state stays explicit rather than CURRENT", async () => {
  const { actor, customer, driver } = await fixture(); const job = await booking(customer.id);
  process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED = "true";
  assert.equal((await goOnline(actor.id)).status, 403);
  assert.equal((await action(actor.id, job.id, "accept")).status, 403);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: job.id } })).driverId, null);
  process.env.NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED = "false";
  const response = await me.GET(request(actor.id, "/api/drivers/me")); const data = await response.json();
  assert.equal(data.documentExpiry.state, "MISSING"); assert.equal(data.documentExpiry.canReceiveNewJobs, true);
  assert.equal((await action(actor.id, job.id, "accept")).status, 200);
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).status, "BUSY");
});

test("PostgreSQL acceptance waits for a concurrent adverse review then rejects without assigning", async () => {
  const { admin, actor, customer, driver } = await fixture(); const doc = await document(actor.id); const job = await booking(customer.id);
  const entered = latch(), resume = latch(), claiming = latch();
  afterReviewWrite = async () => { entered.resolve(); await resume.promise; };
  const reviewing = review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01"); await entered.promise;
  onAvailabilityLock = claiming.resolve;
  const accepting = action(actor.id, job.id, "accept"); await claiming.promise;
  try { assert.equal((await db.booking.findUniqueOrThrow({ where: { id: job.id } })).driverId, null); }
  finally { resume.resolve(); }
  assert.equal((await reviewing).status, 200); assert.equal((await accepting).status, 403);
  const saved = await db.booking.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal(saved.status, "PENDING"); assert.equal(saved.driverId, null);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: job.id, event: "DRIVER_ASSIGNED" } }), 0);
});

test("PostgreSQL online waits for a concurrent adverse review and rereads canonical expiry", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  await db.driver.update({ where: { id: driver.id }, data: { status: "OFFLINE" } });
  const entered = latch(), resume = latch(), online = latch();
  afterReviewWrite = async () => { entered.resolve(); await resume.promise; };
  const reviewing = review(admin.id, driver.id, doc.id, 0, "REJECTED", undefined); await entered.promise;
  onAvailabilityLock = online.resolve;
  const updating = goOnline(actor.id); await online.promise; resume.resolve();
  assert.equal((await reviewing).status, 200); assert.equal((await updating).status, 403);
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).status, "OFFLINE");
});

test("PostgreSQL expiry during an active ride preserves its stages and earnings but finishes offline", async () => {
  const { admin, actor, customer, driver } = await fixture(); const doc = await document(actor.id); const job = await booking(customer.id);
  assert.equal((await action(actor.id, job.id, "accept")).status, 200);
  assert.equal((await review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  const active = await me.GET(request(actor.id, "/api/drivers/me")); const activeData = await active.json();
  assert.equal(activeData.documentExpiry.canReceiveNewJobs, false); assert.equal(activeData.driver.bookings[0].id, job.id);
  assert.equal((await action(actor.id, job.id, "start", "123456")).status, 200);
  await db.driver.update({ where: { id: driver.id }, data: { currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
  assert.equal((await action(actor.id, job.id, "arrive")).status, 200);
  assert.equal((await action(actor.id, job.id, "complete")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: job.id } })).status, "COMPLETED");
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).status, "OFFLINE");
  assert.ok(await db.ledgerEntry.count({ where: { bookingId: job.id } }), "completed ride retains actual earnings ledger");
});

test("PostgreSQL operator approval and reinstatement cannot override a known required expiry", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  assert.equal((await review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  for (const action of ["approve", "reinstate"]) {
    await db.driver.update({ where: { id: driver.id }, data: { approvalStatus: action === "approve" ? "SUBMITTED" : "SUSPENDED", status: "OFFLINE" } });
    const response = await approvals.POST(request(admin.id, "/api/admin/approvals", "POST", { actor: "DRIVER", id: driver.id, action, override: true, note: "Synthetic missing upload migration override must not bypass expiry" }));
    assert.equal(response.status, 403);
    assert.notEqual((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).approvalStatus, "APPROVED");
  }
});

test("PostgreSQL approval and reinstatement wait for an adverse review then reject the canonical expiry", async () => {
  for (const action of ["approve", "reinstate"]) {
    const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
    await db.driver.update({ where: { id: driver.id }, data: { approvalStatus: action === "approve" ? "SUBMITTED" : "SUSPENDED", status: "OFFLINE" } });
    const entered = latch(), resume = latch(), approving = latch();
    afterReviewWrite = async () => { entered.resolve(); await resume.promise; };
    const reviewing = review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01"); await entered.promise;
    onAvailabilityLock = approving.resolve;
    const response = approvals.POST(request(admin.id, "/api/admin/approvals", "POST", { actor: "DRIVER", id: driver.id, action, override: true, note: "Synthetic migration override cannot bypass concurrent expiry review" }));
    await approving.promise; resume.resolve();
    assert.equal((await reviewing).status, 200); assert.equal((await response).status, 403);
    assert.notEqual((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).approvalStatus, "APPROVED");
  }
});

test("PostgreSQL expiry alerts are durable, private and idempotent across repeated sweeps", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  assert.equal((await review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  await db.pushDevice.create({ data: { userId: actor.id, platform: "ANDROID", token: `synthetic-not-a-provider-token-${randomUUID()}` } });
  await db.opsHeartbeat.deleteMany({ where: { name: cursorName } });
  const repeated = await Promise.all(Array.from({ length: 3 }, () => queueDriverDocumentExpiryAlerts()));
  assert.deepEqual(repeated.map(result => result.alertsEnsured), [1, 1, 1]);
  const notifications = await db.notification.findMany({ where: { userId: actor.id, type: "DRIVER_DOCUMENT_EXPIRY" }, include: { deliveries: true } });
  assert.equal(notifications.length, 1); assert.equal(notifications[0].deliveries.length, 1);
  assert.equal(notifications[0].deliveries[0].status, "PENDING");
  assert.deepEqual(notifications[0].data, { href: "/driver/documents", audience: "GENERAL" });
  assert.equal(JSON.stringify(notifications[0].data).includes(doc.id), false);
  assert.deepEqual((await db.opsHeartbeat.findUniqueOrThrow({ where: { name: cursorName } })).detail, { afterDriverId: null });
});

test("PostgreSQL expiry outbox failure rolls back notification and cursor and the next sweep repairs both", async () => {
  const { admin, actor, driver } = await fixture(); const doc = await document(actor.id);
  assert.equal((await review(admin.id, driver.id, doc.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  await db.pushDevice.create({ data: { userId: actor.id, platform: "ANDROID", token: `synthetic-not-a-provider-token-${randomUUID()}` } });
  await db.opsHeartbeat.deleteMany({ where: { name: cursorName } });
  failAlertOutbox = true;
  try { await assert.rejects(queueDriverDocumentExpiryAlerts(), /Injected isolated expiry outbox failure/); }
  finally { failAlertOutbox = false; }
  assert.equal(await db.notification.count({ where: { userId: actor.id, type: "DRIVER_DOCUMENT_EXPIRY" } }), 0);
  assert.equal(await db.opsHeartbeat.count({ where: { name: cursorName } }), 0);
  assert.equal((await queueDriverDocumentExpiryAlerts()).alertsEnsured, 1);
  assert.equal(await db.notification.count({ where: { userId: actor.id, type: "DRIVER_DOCUMENT_EXPIRY" } }), 1);
  assert.equal(await db.opsHeartbeat.count({ where: { name: cursorName } }), 1);
});

test("PostgreSQL bounded expiry sweeps rotate beyond fifty approved drivers without starvation", async () => {
  const { actor, driver } = await fixture();
  await db.driver.update({ where: { id: driver.id }, data: { approvalStatus: "SUBMITTED" } });
  const ids = Array.from({ length: 51 }, () => `expiry-ci-${randomUUID()}`);
  await db.user.createMany({ data: ids.map(id => ({ id, name: "Synthetic expiry rotation CI", email: `${id}@example.invalid`, phone: id, role: "DRIVER" as const })) });
  userIds.push(...ids);
  await db.driver.createMany({ data: ids.map(userId => ({ userId, vehicle: "Synthetic CI car", status: "OFFLINE" as const, approvalStatus: "APPROVED" as const })) });
  await db.onboardingDocument.createMany({ data: ids.map(userId => ({ userId, kind: "license", storagePath: `synthetic-${userId}/license/${randomUUID()}.jpg`, sizeBytes: 100, contentType: "image/jpeg", verifiedExpiryDate: new Date("2000-01-01"), expiryDecision: "VERIFIED", expiryReviewedAt: new Date(), expiryReviewVersion: 1 })) });
  await db.opsHeartbeat.deleteMany({ where: { name: cursorName } });
  const first = await queueDriverDocumentExpiryAlerts();
  assert.equal(first.driversChecked, 50); assert.equal(first.hasMore, true); assert.equal(first.alertsEnsured, 50);
  const second = await queueDriverDocumentExpiryAlerts();
  assert.equal(second.driversChecked, 1); assert.equal(second.hasMore, false); assert.equal(second.alertsEnsured, 1);
  assert.equal(await db.notification.count({ where: { userId: { in: ids }, type: "DRIVER_DOCUMENT_EXPIRY" } }), 51);
  assert.equal(await db.notification.count({ where: { userId: actor.id, type: "DRIVER_DOCUMENT_EXPIRY" } }), 0);
  await queueDriverDocumentExpiryAlerts();
  assert.equal(await db.notification.count({ where: { userId: { in: ids }, type: "DRIVER_DOCUMENT_EXPIRY" } }), 51);
});

test("PostgreSQL a newer explicit renewal review suppresses obsolete expired-document alerts", async () => {
  const { admin, actor, driver } = await fixture(); const old = await document(actor.id);
  assert.equal((await review(admin.id, driver.id, old.id, 0, "VERIFIED", "2000-01-01")).status, 200);
  const replacement = await document(actor.id, "license", "2099-12-31");
  assert.equal((await review(admin.id, driver.id, replacement.id, 0, "VERIFIED", "2099-12-31")).status, 200);
  const registration = await document(actor.id, "registration", "2099-12-31");
  assert.equal((await review(admin.id, driver.id, registration.id, 0, "VERIFIED", "2099-12-31")).status, 200);
  await db.opsHeartbeat.deleteMany({ where: { name: cursorName } });
  assert.equal((await queueDriverDocumentExpiryAlerts()).alertsEnsured, 0);
  assert.equal(await db.notification.count({ where: { userId: actor.id, type: "DRIVER_DOCUMENT_EXPIRY" } }), 0);
  assert.equal(await db.documentExpiryReview.count({ where: { documentId: old.id } }), 1, "old evidence remains append-only despite superseding review");
});

test("PostgreSQL a targeted approval link reaches a General beyond the first hundred without leaking private documents", async () => {
  const { admin, actor, driver } = await fixture();
  const ids = Array.from({ length: 101 }, () => `expiry-ci-${randomUUID()}`);
  await db.user.createMany({ data: ids.map(id => ({ id, name: "Synthetic targeted approval CI", email: `${id}@example.invalid`, phone: id, role: "DRIVER" as const })) });
  userIds.push(...ids);
  await db.driver.createMany({ data: ids.map(userId => ({ userId, vehicle: "Synthetic CI target queue car", status: "OFFLINE" as const, approvalStatus: "APPROVED" as const, approvalUpdatedAt: new Date("2000-01-01") })) });
  await db.driver.update({ where: { id: driver.id }, data: { approvalUpdatedAt: new Date("2099-01-01") } });
  const doc = await document(actor.id, "license", "2099-12-31");
  const oldPage = await approvals.GET(request(admin.id, "/api/admin/approvals?status=APPROVED"));
  assert.equal(oldPage.status, 200);
  const oldData = await oldPage.json();
  assert.equal(oldData.drivers.length, 100);
  assert.equal(oldData.drivers.some((row: { id: string }) => row.id === driver.id), false, "fixture proves target sits outside the old take100 queue");
  const response = await approvals.GET(request(admin.id, `/api/admin/approvals?driverId=${encodeURIComponent(driver.id)}`));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.drivers.map((row: { id: string }) => row.id), [driver.id]);
  assert.deepEqual(data.merchants, []); assert.equal(data.targetedDriverId, driver.id);
  assert.equal(data.drivers[0].documentExpiry.state, "MISSING");
  assert.equal(data.drivers[0].documentExpiry.documents.find((row: { kind: string }) => row.kind === "license").state, "PENDING");
  assert.equal(JSON.stringify(data).includes(doc.storagePath), false);
  assert.equal(JSON.stringify(data).includes(actor.supabaseId!), false);
  assert.deepEqual(Object.keys(data.drivers[0].user).sort(), ["email", "name", "phone"]);
  const differentStatus = await approvals.GET(request(admin.id, `/api/admin/approvals?driverId=${driver.id}&status=SUSPENDED`));
  assert.deepEqual((await differentStatus.json()).drivers, [], "targeted lookup still respects an explicit status filter");
  assert.equal((await approvals.GET(request(actor.id, `/api/admin/approvals?driverId=${driver.id}`))).status, 401);
  for (const invalid of ["", "../other", "a".repeat(201)]) {
    assert.equal((await approvals.GET(request(admin.id, `/api/admin/approvals?driverId=${encodeURIComponent(invalid)}`))).status, 400);
  }
});
