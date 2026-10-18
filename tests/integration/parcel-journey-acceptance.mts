import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", ADMIN_EMAILS: "",
  PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_parcel_no_provider_calls",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic_parcel_no_provider_calls", NOAH_QUOTE_SECRET: "synthetic-local-parcel-quote-secret",
  NOWWW_PARCEL_ENABLED: "true", NOWWW_PARCEL_SUPPORTED_SIZES: "small,medium",
  NOWWW_PARCEL_POLICY_VERSION: "synthetic-parcel-policy-v1",
  NOWWW_PARCEL_SERVICE_POLICY: "Synthetic isolated test policy only. No real goods, legal approval, weight or dimension limits are represented.",
});
for (const name of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[name];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient }; const originalClient = globals.prisma;
globals.prisma = db;
const originalFetch = globalThis.fetch; let roadRequests = 0;
globalThis.fetch = async input => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.hostname, "api.mapbox.com", "Unexpected external HTTP is forbidden");
  assert.match(url.pathname, /^\/directions\/v5\/mapbox\/driving\//); roadRequests++;
  return Response.json({ routes: [{ distance: 6000, duration: 720, geometry: { type: "LineString", coordinates: [[28.14, -25.64], [28.18, -25.66]] } }] });
};

const tag = randomUUID();
const customerId = `parcel-customer-${tag}`; const strangerId = `parcel-stranger-${tag}`; const operatorId = `parcel-operator-${tag}`;
const generalIds = [`parcel-general-a-${tag}`, `parcel-general-b-${tag}`];
const userIds = [customerId, strangerId, operatorId, ...generalIds];
const bookingIds: string[] = [];
const pickup = { address: "Synthetic sender pickup, isolated fixture", lat: -25.64, lng: 28.14 };
const dropoff = { address: "Synthetic recipient dropoff, isolated fixture", lat: -25.66, lng: 28.18 };
const parcel = (share = false) => ({
  version: 1, senderName: "Synthetic Parcel Sender", recipientName: "Synthetic Parcel Recipient",
  pickupInstructions: "Meet the sender at reception", dropoffInstructions: "Ask for the recipient at the marked entrance",
  description: "Synthetic sealed fixture box", size: "small", handlingInstructions: "Keep the fixture upright",
  contactDisclosureConsent: share,
  ...(share ? { contacts: { sender: "+27821111111", recipient: "+27821111112" } } : {}),
  policyVersion: "synthetic-parcel-policy-v1", policyAccepted: true,
});
const quoteRoute = await import("../../app/api/transport/quote/route");
const confirmRoute = await import("../../app/api/transport/confirm/route");
const jobs = await import("../../app/api/drivers/jobs/route");
const detail = await import("../../app/api/bookings/[id]/route");
const driverMe = await import("../../app/api/drivers/me/route");
const issueRoute = await import("../../app/api/bookings/[id]/parcel-issue/route");
const supportQueue = await import("../../app/api/admin/support/route");
const receiptRoute = await import("../../app/api/bookings/[id]/receipt/route");
const { markBookingPaid } = await import("../../lib/payments");
const { resetRateLimits } = await import("../../lib/rate-limit");
const { signTransport } = await import("../../lib/transport");

function request(actor?: string, body?: unknown, path = "/api/transport/quote", method = body === undefined ? "GET" : "POST") {
  return new Request(`http://127.0.0.1${path}`, { method,
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const act = (actor: string, bookingId: string, action: string, code?: string) => jobs.POST(request(actor, { bookingId, action, ...(code === undefined ? {} : { otp: code }) }, "/api/drivers/jobs"));
const report = (actor: string | undefined, bookingId: string, input: unknown) => issueRoute.POST(request(actor, input, `/api/bookings/${bookingId}/parcel-issue`), context(bookingId));

before(async () => {
  await db.user.createMany({ data: userIds.map(id => ({ id, email: `${id}@example.invalid`, phone: `private-login-${id}`, name: "Synthetic parcel actor", role: id === operatorId ? "ADMIN" as const : generalIds.includes(id) ? "DRIVER" as const : "USER" as const })) });
  for (const userId of generalIds) await db.driver.create({ data: { userId, vehicle: "Synthetic fixture vehicle", approvalStatus: "APPROVED", status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } });
  for (const userId of userIds) await db.pushDevice.create({ data: { userId, platform: "ANDROID", token: `ExpoPushToken[synthetic-${userId}]` } });
});
after(async () => {
  globals.prisma = db; globalThis.fetch = originalFetch;
  try {
    if (bookingIds.length) await db.notification.deleteMany({ where: { OR: bookingIds.map(bookingId => ({ data: { path: ["bookingId"], equals: bookingId } })) } });
    await db.supportCase.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds }, userId: customerId } });
    await db.driver.deleteMany({ where: { userId: { in: generalIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.booking.count({ where: { id: { in: bookingIds } } }), 0);
    assert.equal(await db.user.count({ where: { id: { in: userIds } } }), 0);
  } finally { globals.prisma = originalClient; await db.$disconnect(); }
});

async function quoteAndConfirm(share = false) {
  await db.driver.updateMany({ where: { userId: { in: generalIds } }, data: { status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } });
  const quoted = await quoteRoute.POST(request(customerId, { pickup, dropoff, service: "DELIVERY", parcel: parcel(share) }), undefined);
  assert.equal(quoted.status, 200);
  const { quote, token } = await quoted.json();
  const id = `trip_${quote.id}`; bookingIds.push(id);
  const confirmed = await Promise.all(Array.from({ length: 3 }, () => confirmRoute.POST(request(customerId, { token, confirmed: true }))));
  assert.deepEqual(confirmed.map(response => response.status), [200, 200, 200]);
  assert.equal(await db.booking.count({ where: { id } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "CREATED" } }), 1);
  return { id, quote, token };
}
async function destinationGps(userId: string) {
  assert.equal((await driverMe.PATCH(request(userId, { currentLat: dropoff.lat, currentLng: dropoff.lng, accuracy: 5 }, "/api/drivers/me", "PATCH"))).status, 200);
}

test("actual PostgreSQL parcel handlers preserve signed details, consent and distinct pickup/delivery verification", async () => {
  const { id, quote } = await quoteAndConfirm(true);
  assert.deepEqual(quote.parcel, parcel(true));
  assert.equal(quote.pickup.instructions, parcel().pickupInstructions);
  assert.equal(quote.dropoff.instructions, parcel().dropoffInstructions);
  assert.equal((await act(generalIds[0], id, "accept")).status, 409);
  await markBookingPaid({ bookingId: id, mode: "webhook", provider: "stripe" });
  const feed = await (await jobs.GET(request(generalIds[0]))).json();
  const offered = feed.jobs.find((job: { id: string }) => job.id === id);
  assert.deepEqual(offered.parcel, { size: "small" });
  assert.equal(JSON.stringify(offered).includes("Synthetic Parcel Sender"), false);
  assert.equal(JSON.stringify(offered).includes("+27821111111"), false);
  const accepted = await act(generalIds[0], id, "accept"); assert.equal(accepted.status, 200);
  const assigned = (await accepted.json()).booking;
  assert.deepEqual(assigned.parcel, parcel(true));
  assert.equal(assigned.user.phone, null);
  assert.equal(assigned.otpCode, undefined); assert.equal(assigned.pickupCode, undefined);
  assert.equal((await detail.GET(request(strangerId), context(id))).status, 404);
  const owned = (await (await detail.GET(request(customerId), context(id))).json()).booking;
  assert.deepEqual(owned.parcel, parcel(true));
  const stored = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.match(stored.pickupCode!, /^\d{6}$/); assert.match(stored.otpCode!, /^\d{6}$/);
  assert.notEqual(stored.pickupCode, stored.otpCode, "Pickup and delivery must be different secrets");
  assert.equal((await act(generalIds[1], id, "start", stored.pickupCode!)).status, 403);
  assert.equal((await act(generalIds[0], id, "complete", stored.otpCode!)).status, 409);
  assert.equal((await act(generalIds[0], id, "start", stored.otpCode!)).status, 400);
  assert.equal((await act(generalIds[0], id, "start", stored.pickupCode!)).status, 200);
  const collected = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(collected.status, "IN_PROGRESS"); assert.equal(collected.pickupVerified, true); assert.equal(collected.otpVerified, false);
  assert.equal((await act(generalIds[0], id, "arrive")).status, 409);
  await destinationGps(generalIds[0]); assert.equal((await act(generalIds[0], id, "arrive")).status, 200);
  assert.equal((await act(generalIds[0], id, "complete", stored.pickupCode!)).status, 400);
  const completion = await act(generalIds[0], id, "complete", stored.otpCode!); assert.equal(completion.status, 200);
  const completionPayload = (await completion.json()).booking;
  assert.equal(completionPayload.parcel, null); assert.equal(completionPayload.handover, undefined);
  assert.equal(JSON.stringify(completionPayload).includes("+27821111111"), false);
  assert.equal(JSON.stringify(completionPayload).includes(pickup.address), false);
  const oldAssignment = await detail.GET(request(generalIds[0]), context(id)); assert.equal(oldAssignment.status, 200);
  const oldAssignmentPayload = (await oldAssignment.json()).booking;
  assert.equal(oldAssignmentPayload.parcel, null); assert.equal(oldAssignmentPayload.handover, undefined);
  assert.equal(JSON.stringify(oldAssignmentPayload).includes("+27821111111"), false);
  assert.equal((await act(generalIds[0], id, "complete", stored.otpCode!)).status, 409);
  const completed = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(completed.status, "COMPLETED"); assert.equal(completed.pickupVerified, true); assert.equal(completed.otpVerified, true);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "PICKUP_VERIFIED" } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "DELIVERY_VERIFIED" } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "COMPLETED" } }), 1);
  const ledger = await db.ledgerEntry.findMany({ where: { bookingId: id } });
  assert.equal(ledger.reduce((sum, row) => sum + row.amountCents, 0), 0);
  assert.equal(new Set(ledger.map(row => row.reference)).size, ledger.length);
  assert.equal(await db.notification.count({ where: { userId: customerId, type: "TRIP_COMPLETED" } }), 1);
  assert.equal(await db.notificationDelivery.count({ where: { notification: { userId: customerId, type: "TRIP_COMPLETED" }, status: "PENDING" } }), 1, "Queued work is not provider delivery evidence");
  const receipt = await (await receiptRoute.GET(request(customerId), context(id))).json();
  assert.equal(receipt.receipt.service, "DELIVERY"); assert.equal(receipt.receipt.status, "COMPLETED");
  assert.equal(JSON.stringify(receipt).includes(stored.otpCode!), false); assert.equal(JSON.stringify(receipt).includes("+27821111111"), false);
});

test("parcel issues are authorized, stage-specific, atomic, retryable and operator-visible without false completion", async () => {
  resetRateLimits(); const { id } = await quoteAndConfirm(false);
  await markBookingPaid({ bookingId: id, mode: "webhook", provider: "stripe" });
  const accepted = await act(generalIds[0], id, "accept"); assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).booking.parcel.contacts, undefined);
  const failedCollection = { issue: "FAILED_COLLECTION", reason: "The synthetic sender is unavailable at the pickup entrance.", clientIssueId: randomUUID() };
  assert.equal((await report(undefined, id, failedCollection)).status, 401);
  assert.equal((await report(strangerId, id, failedCollection)).status, 404);
  assert.equal((await report(generalIds[1], id, failedCollection)).status, 404);
  assert.equal((await report(generalIds[0], id, { ...failedCollection, issue: "RETURN_REQUESTED" })).status, 409);
  const before = await db.booking.findUniqueOrThrow({ where: { id } });
  const faulted = new Proxy(db, { get(target, property) {
    if (property === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>) => target.$transaction(tx => work(new Proxy(tx, { get(transaction, delegate) {
      if (delegate === "notificationDelivery") return { createMany: (args: Prisma.NotificationDeliveryCreateManyArgs) => transaction.notificationDelivery.createMany({ ...args, data: (Array.isArray(args.data) ? args.data : [args.data]).map(row => ({ ...row, deviceId: "nonexistent-parcel-test-device" })) }) };
      const value = Reflect.get(transaction, delegate); return typeof value === "function" ? value.bind(transaction) : value;
    } })));
    const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
  } });
  globals.prisma = faulted;
  try { assert.equal((await report(generalIds[0], id, failedCollection)).status, 503); }
  finally { globals.prisma = db; }
  assert.equal(await db.supportCase.count({ where: { bookingId: id } }), 0);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUPPORT_OPENED" } }), 0);
  assert.deepEqual((await db.booking.findUniqueOrThrow({ where: { id } })).aiAgentLog, before.aiAgentLog);
  const retries = await Promise.all([report(generalIds[0], id, failedCollection), report(generalIds[0], id, failedCollection)]);
  assert.deepEqual(retries.map(response => response.status).sort(), [200, 201]);
  const saved = await retries[0].json(); const caseId = saved.case.id;
  assert.equal(await db.supportCase.count({ where: { bookingId: id } }), 1);
  assert.equal(await db.supportMessage.count({ where: { caseId } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUPPORT_OPENED" } }), 1);
  assert.equal(await db.notification.count({ where: { userId: operatorId, type: "PARCEL_ISSUE", data: { path: ["caseId"], equals: caseId } } }), 1);
  assert.equal(await db.notificationDelivery.count({ where: { notification: { userId: operatorId, type: "PARCEL_ISSUE", data: { path: ["caseId"], equals: caseId } }, status: "PENDING" } }), 1);
  const queue = await supportQueue.GET(request(operatorId, undefined, "/api/admin/support")); assert.equal(queue.status, 200);
  const queued = (await queue.json()).cases.find((row: { id: string }) => row.id === caseId);
  assert.equal(queued.category, "DELIVERY_ISSUE"); assert.equal(queued.severity, "HIGH");
  assert.equal(queued.messages[0].body, failedCollection.reason);
  const reported = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.deepEqual(
    [reported.status, reported.driverId, reported.paymentStatus, reported.pickupVerified, reported.otpVerified, reported.pickupCode, reported.otpCode, reported.totalCents],
    [before.status, before.driverId, before.paymentStatus, before.pickupVerified, before.otpVerified, before.pickupCode, before.otpCode, before.totalCents],
    "Reporting must not alter assignment, money, handover secrets or fulfillment milestones",
  );
  assert.equal((await act(generalIds[0], id, "cancel")).status, 200);
  resetRateLimits(); assert.equal((await report(generalIds[0], id, failedCollection)).status, 404, "An old case key cannot bypass lost assignment");
  assert.equal((await act(generalIds[1], id, "accept")).status, 200);
  const reassigned = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal((await act(generalIds[1], id, "start", reassigned.pickupCode!)).status, 200);
  resetRateLimits(); assert.equal((await report(generalIds[1], id, { ...failedCollection, clientIssueId: randomUUID() })).status, 409);
  const returnRequest = { issue: "RETURN_REQUESTED", reason: "The synthetic customer requests operator-coordinated return next steps.", clientIssueId: randomUUID() };
  const requested = await report(customerId, id, returnRequest); assert.equal(requested.status, 201);
  assert.equal((await report(customerId, id, { ...returnRequest, reason: "A different request with the same retry key is not allowed." })).status, 409);
  const stillInProgress = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(stillInProgress.status, "IN_PROGRESS"); assert.equal(stillInProgress.pickupVerified, true); assert.equal(stillInProgress.otpVerified, false);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: { in: ["COMPLETED", "DELIVERY_VERIFIED"] } } }), 0);
  const unavailable = { issue: "RECIPIENT_UNAVAILABLE", reason: "The synthetic recipient could not be found at the destination.", clientIssueId: randomUUID() };
  assert.equal((await report(generalIds[1], id, unavailable)).status, 409);
  await destinationGps(generalIds[1]); assert.equal((await act(generalIds[1], id, "arrive")).status, 200);
  assert.equal((await report(generalIds[1], id, unavailable)).status, 201);
  const awaitingOperator = await db.booking.findUniqueOrThrow({ where: { id } });
  assert.equal(awaitingOperator.status, "ARRIVED"); assert.equal(awaitingOperator.otpVerified, false);
  assert.equal((awaitingOperator.aiAgentLog as Prisma.JsonObject).parcelIssue && ((awaitingOperator.aiAgentLog as Prisma.JsonObject).parcelIssue as Prisma.JsonObject).status, "AWAITING_OPERATOR");
  assert.equal((await act(generalIds[1], id, "complete", "incorrect-synthetic-code")).status, 400);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "ARRIVED");
});

test("strict parcel policy and consent failures occur before road work and signed confirmation rejects stale policy", async () => {
  resetRateLimits(); const before = roadRequests;
  for (const body of [
    { pickup, dropoff, service: "DELIVERY" },
    { pickup, dropoff, service: "DELIVERY", parcel: { ...parcel(), policyAccepted: false } },
    { pickup, dropoff, service: "DELIVERY", parcel: { ...parcel(), contacts: { recipient: "+27821111112" } } },
    { pickup, dropoff, service: "DELIVERY", parcel: { ...parcel(), size: "large" } },
    { pickup, dropoff, service: "DELIVERY", parcel: { ...parcel(), handlingInstructions: "Call 0821111111" } },
  ]) assert.equal((await quoteRoute.POST(request(customerId, body), undefined)).status, 400);
  assert.equal(roadRequests, before);
  const { prepareTransport } = await import("../../lib/transport");
  const signed = await prepareTransport(customerId, { pickup, dropoff, service: "DELIVERY", parcel: parcel() });
  const token = signTransport(signed); const untouchedId = `trip_${signed.id}`; bookingIds.push(untouchedId);
  const originalVersion = process.env.NOWWW_PARCEL_POLICY_VERSION;
  process.env.NOWWW_PARCEL_POLICY_VERSION = "synthetic-changed-policy";
  try { assert.equal((await confirmRoute.POST(request(customerId, { token, confirmed: true }))).status, 409); }
  finally { process.env.NOWWW_PARCEL_POLICY_VERSION = originalVersion; }
  assert.equal(await db.booking.count({ where: { id: untouchedId } }), 0);
  process.env.NOWWW_PARCEL_ENABLED = "false";
  try { assert.equal((await quoteRoute.POST(request(customerId, { pickup, dropoff, service: "DELIVERY", parcel: parcel() }), undefined)).status, 400); }
  finally { process.env.NOWWW_PARCEL_ENABLED = "true"; }
});

test("an in-flight parcel issue rechecks assignment after an actual General release wins the booking lock", async () => {
  resetRateLimits(); const { id } = await quoteAndConfirm(false);
  await markBookingPaid({ bookingId: id, mode: "webhook", provider: "stripe" });
  assert.equal((await act(generalIds[0], id, "accept")).status, 200);
  let unlock = () => {}; let held = () => {};
  const gate = new Promise<void>(resolve => { unlock = resolve; });
  const lockReady = new Promise<void>(resolve => { held = resolve; });
  const holding = db.$transaction(async tx => { await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${id} FOR UPDATE`; held(); await gate; }, { timeout: 10000 });
  let releasing: Promise<Response> | undefined; let reporting: Promise<Response> | undefined;
  async function blocked(pid: number) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const [{ waiting }] = await db.$queryRaw<Array<{ waiting: boolean }>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid = ${pid} AND wait_event_type = 'Lock') AS waiting`;
      if (waiting) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail("The actual handler must reach the held PostgreSQL booking lock");
  }
  function observeTransaction(onStarted: (pid: number) => void) {
    return new Proxy(db, { get(target, property) {
      if (property === "$transaction") return <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>) => target.$transaction(async tx => {
        const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        onStarted(pid); return work(tx);
      }, { timeout: 10000 });
      const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
    } });
  }
  try {
    await lockReady;
    let releaseStarted: (pid: number) => void = () => {}; const releasePid = new Promise<number>(resolve => { releaseStarted = resolve; });
    globals.prisma = observeTransaction(releaseStarted);
    releasing = act(generalIds[0], id, "cancel");
    await blocked(await releasePid);
    let issueStarted: (pid: number) => void = () => {}; const issuePid = new Promise<number>(resolve => { issueStarted = resolve; });
    globals.prisma = observeTransaction(issueStarted);
    reporting = report(generalIds[0], id, { issue: "FAILED_COLLECTION", reason: "Synthetic issue request queued behind an authorized General release.", clientIssueId: randomUUID() });
    await blocked(await issuePid);
    unlock(); await holding;
    assert.equal((await releasing).status, 200);
    assert.equal((await reporting).status, 404);
    const released = await db.booking.findUniqueOrThrow({ where: { id } });
    assert.equal(released.driverId, null); assert.equal(released.status, "PENDING");
    assert.equal(released.pickupVerified, false); assert.equal(released.otpVerified, false);
    assert.equal(await db.supportCase.count({ where: { bookingId: id } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: id, event: "SUPPORT_OPENED" } }), 0);
  } finally {
    unlock(); await Promise.allSettled([holding, releasing, reporting]); globals.prisma = db;
  }
});
