import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// This walks actual handlers and PostgreSQL. Only identity and the road provider
// are synthetic; it is not staging, a payment-provider check or handset UAT.
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", PAYMENT_PROVIDER: "stripe",
  STRIPE_SECRET_KEY: "sk_test_synthetic_ride_journey_no_provider_calls",
  NEXT_PUBLIC_MAPBOX_TOKEN: "pk.synthetic_ride_journey_no_provider_calls",
  NOAH_QUOTE_SECRET: "synthetic-local-ride-acceptance-secret",
  NOWWW_DRIVER_KEEP_RATE: "0.8",
});
for (const name of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[name];

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previousClient = globals.prisma;
globals.prisma = db;
const originalFetch = globalThis.fetch;
let roadRequests = 0;
let failRoad = false;
globalThis.fetch = async input => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.hostname, "api.mapbox.com", "Any unexpected outbound request is forbidden");
  assert.match(url.pathname, /^\/directions\/v5\/mapbox\/driving\//);
  roadRequests++;
  if (failRoad) return Response.json({ code: "synthetic unavailable" }, { status: 503 });
  return Response.json({ routes: [{ distance: 6000, duration: 720, geometry: { type: "LineString", coordinates: [[28.14, -25.64], [28.18, -25.66]] } }] });
};

const tag = randomUUID();
const customerId = `qa-ride-customer-${tag}`;
const strangerId = `qa-ride-stranger-${tag}`;
const driverUserIds = [`qa-ride-driver-a-${tag}`, `qa-ride-driver-b-${tag}`];
const earningsUserId = `qa-ride-earnings-${tag}`;
const userIds = [customerId, strangerId, ...driverUserIds, earningsUserId];
const bookingIds: string[] = [];
const pickup = { address: "Synthetic QA pickup, isolated fixture", lat: -25.64, lng: 28.14, instructions: "Synthetic fixture: use the marked entrance" };
const dropoff = { address: "Synthetic QA destination, isolated fixture", lat: -25.66, lng: 28.18, instructions: "Synthetic fixture: meet at the reception" };

const quoteRoute = await import("../../app/api/transport/quote/route");
const confirmRoute = await import("../../app/api/transport/confirm/route");
const jobs = await import("../../app/api/drivers/jobs/route");
const detail = await import("../../app/api/bookings/[id]/route");
const receiptRoute = await import("../../app/api/bookings/[id]/receipt/route");
const ratingRoute = await import("../../app/api/bookings/[id]/rating/route");
const otp = await import("../../app/api/bookings/[id]/otp/route");
const driverProfile = await import("../../app/api/drivers/me/route");
const earnings = await import("../../app/api/drivers/earnings/route");
const { markBookingPaid } = await import("../../lib/payments");
const { openWave } = await import("../../lib/dispatch-offers");
const { signTransport } = await import("../../lib/transport");

function request(actor?: string, body?: unknown, path = "/api/transport/quote") {
  return new Request(`http://127.0.0.1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const act = (actor: string, bookingId: string, action: string, code?: string) => jobs.POST(request(actor, { bookingId, action, ...(code === undefined ? {} : { otp: code }) }, "/api/drivers/jobs"));

before(async () => {
  await db.user.createMany({ data: userIds.map((id, i) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic QA actor", role: i < 2 ? "USER" as const : "DRIVER" as const })) });
  for (const userId of driverUserIds) await db.driver.create({ data: { userId, vehicle: "Synthetic QA vehicle", rideProduct: "go", approvalStatus: "APPROVED", status: "ONLINE", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 5, locationUpdatedAt: new Date() } });
  for (const userId of userIds) await db.pushDevice.create({ data: { userId, platform: "WEB", token: `https://push.example.invalid/synthetic/${userId}` } });
});

after(async () => {
  globalThis.fetch = originalFetch;
  globals.prisma = db;
  try {
    // Delete only this run's actors and bookings. Conversation/outbox children
    // are scoped explicitly; no retained database or other suite is reset.
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds }, userId: customerId } });
    await db.driver.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.booking.count({ where: { id: { in: bookingIds } } }), 0, "Journey fixtures must be removed");
    assert.equal(await db.user.count({ where: { id: { in: userIds } } }), 0, "Actor fixtures must be removed");
  } finally {
    globals.prisma = previousClient;
    await db.$disconnect();
  }
});

/** Keep all SQL real, injecting only an enqueue failure at the transaction edge. */
async function withFailedWrite<T>(stage: "notificationDelivery" | "ledgerEntry" | "rewardEntry", work: () => Promise<T>) {
  const client = new Proxy(db, {
    get(target, property) {
      if (property === "$transaction") return <R,>(fn: (tx: Prisma.TransactionClient) => Promise<R>, options?: { maxWait?: number; timeout?: number }) => target.$transaction(tx => fn(new Proxy(tx, {
        get(transaction, delegate) {
          if (delegate === stage) return new Proxy(transaction[stage], {
            get(delivery, operation) {
              if (operation === "createMany") return async () => { throw new Error(`Synthetic ${stage} write failure`); };
              const value = Reflect.get(delivery, operation);
              return typeof value === "function" ? value.bind(delivery) : value;
            },
          });
          const value = Reflect.get(transaction, delegate);
          return typeof value === "function" ? value.bind(transaction) : value;
        },
      })), options);
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  globals.prisma = client;
  try { return await work(); } finally { globals.prisma = db; }
}

test("real PostgreSQL ride handlers compose quote, repeated confirmation, atomic payment, competing claims, verified trip, outbox and earnings", async () => {
  const quoteBody = { pickup, dropoff, service: "RIDE", productId: "go", pickupInstructions: pickup.instructions, dropoffInstructions: dropoff.instructions };
  assert.equal((await quoteRoute.POST(request(undefined, quoteBody), undefined)).status, 401);
  assert.equal(roadRequests, 0, "Anonymous callers cannot spend provider routing");
  assert.equal((await quoteRoute.POST(request(customerId, { ...quoteBody, pickupInstructions: "x".repeat(501) }), undefined)).status, 400);
  assert.equal(roadRequests, 0, "Invalid directions must be rejected before billed routing");
  failRoad = true;
  try {
    assert.equal((await quoteRoute.POST(request(customerId, quoteBody), undefined)).status, 400);
    assert.equal(await db.booking.count({ where: { userId: customerId } }), 0, "Routing failure cannot create a booking");
  } finally { failRoad = false; }
  const quoted = await quoteRoute.POST(request(customerId, quoteBody), undefined);
  assert.equal(quoted.status, 200);
  const { quote, token } = await quoted.json();
  assert.equal(quote.route.distanceKm, 6);
  assert.equal(quote.totalCents, quote.fare.baseCents + quote.fare.distanceCents + quote.fare.minimumAdjustmentCents);
  assert.equal(quote.testMode, true, "This is explicitly a synthetic test fare");
  assert.equal(quote.pickup.instructions, pickup.instructions);
  assert.equal(quote.dropoff.instructions, dropoff.instructions);
  assert.ok(quote.availableDrivers >= 2);
  const bookingId = `trip_${quote.id}`;
  // Register before any concurrent write/assertion so a failing regression
  // never leaves its successful sibling's synthetic booking behind.
  bookingIds.push(bookingId);
  assert.equal((await confirmRoute.POST(request(customerId, { token, confirmed: false }))).status, 400);
  assert.equal((await confirmRoute.POST(request(strangerId, { token, confirmed: true }))).status, 409);
  assert.equal((await confirmRoute.POST(request(customerId, { token: signTransport({ ...quote, expiresAt: 0 }), confirmed: true }))).status, 409);
  const confirmations = await Promise.all(Array.from({ length: 3 }, () => confirmRoute.POST(request(customerId, { token, confirmed: true }))));
  assert.deepEqual(confirmations.map(response => response.status), [200, 200, 200]);
  const confirmed = await Promise.all(confirmations.map(response => response.json()));
  assert.ok(confirmed.every(result => result.bookingId === bookingId && result.paymentStatus === "UNPAID"));
  assert.equal(await db.booking.count({ where: { userId: customerId } }), 1, "A timed-out confirmation retry refers to one booking");
  assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "CREATED" } }), 1, "Creation history belongs to the booking, not each confirmation retry");
  const beforeRating = await ratingRoute.GET(request(customerId), context(bookingId));
  assert.equal(beforeRating.status, 200);
  assert.deepEqual(await beforeRating.json(), { rating: null, eligible: false });
  assert.equal((await ratingRoute.POST(request(customerId, { stars: 5, comment: "Synthetic feedback" }), context(bookingId))).status, 400, "A pending request cannot be rated");
  assert.equal((await jobs.GET(request(driverUserIds[0]))).status, 200);
  assert.equal((await act(driverUserIds[0], bookingId, "accept")).status, 409, "An unpaid booking cannot be claimed");
  assert.equal((await detail.GET(request(strangerId), context(bookingId))).status, 404);

  await assert.rejects(withFailedWrite("notificationDelivery", () => markBookingPaid({ bookingId, mode: "webhook", provider: "stripe" })), /Synthetic notificationDelivery write failure/);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).paymentStatus, "UNPAID");
  assert.equal(await db.ledgerEntry.count({ where: { bookingId } }), 0);
  assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "PAYMENT_CONFIRMED" } }), 0);
  await Promise.all(Array.from({ length: 3 }, () => markBookingPaid({ bookingId, mode: "webhook", provider: "stripe" })));
  assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "PAYMENT_CONFIRMED" } }), 1);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId, entryType: "CHARGE" } }), 1);
  assert.equal(await db.notification.count({ where: { userId: customerId, type: "PAYMENT_RECEIVED" } }), 1);
  const paymentOutbox = await db.notificationDelivery.findMany({ where: { notification: { userId: customerId, type: "PAYMENT_RECEIVED" } } });
  assert.equal(paymentOutbox.length, 1);
  assert.equal(paymentOutbox[0].status, "PENDING", "Queued push is not handset delivery proof");
  const wave = await openWave(bookingId);
  assert.equal(wave.offered, 2);
  const claims = await Promise.all(driverUserIds.map(id => act(id, bookingId, "accept")));
  assert.deepEqual(claims.map(response => response.status).sort(), [200, 409]);
  const winnerIndex = claims.findIndex(response => response.status === 200);
  const winnerUserId = driverUserIds[winnerIndex];
  const loserUserId = driverUserIds[1 - winnerIndex];
  const assigned = await db.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { driver: true } });
  assert.equal(assigned.driver?.userId, winnerUserId);
  assert.equal(await db.driver.count({ where: { userId: { in: driverUserIds }, status: "BUSY" } }), 1);
  assert.deepEqual((await db.dispatchOffer.findMany({ where: { bookingId }, select: { status: true } })).map(row => row.status).sort(), ["ACCEPTED", "SUPERSEDED"]);
  const winnerPayload = await claims[winnerIndex].json();
  assert.equal(winnerPayload.booking.otpCode, undefined);
  assert.equal(winnerPayload.booking.pickupCode, undefined);
  assert.equal(winnerPayload.booking.pickup.instructions, pickup.instructions);
  assert.equal(winnerPayload.booking.dropoff.instructions, dropoff.instructions);
  assert.equal((await act(loserUserId, bookingId, "start", assigned.otpCode!)).status, 403);
  assert.equal((await otp.POST(request(winnerUserId, { action: "verify", code: assigned.otpCode }), context(bookingId))).status, 409);
  assert.equal((await act(winnerUserId, bookingId, "arrive")).status, 409);
  const incorrectCode = assigned.otpCode === "000000" ? "111111" : "000000";
  assert.equal((await act(winnerUserId, bookingId, "start", incorrectCode)).status, 400);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).otpAttempts, 1);
  assert.equal((await act(winnerUserId, bookingId, "start", assigned.otpCode!)).status, 200);
  assert.equal((await act(winnerUserId, bookingId, "arrive")).status, 409, "Pickup GPS is insufficient for destination arrival");
  assert.equal((await driverProfile.PATCH(new Request("http://127.0.0.1/api/drivers/me", { method: "PATCH", headers: { "content-type": "application/json", "x-nowww-user-id": winnerUserId }, body: JSON.stringify({ currentLat: dropoff.lat, currentLng: dropoff.lng, accuracy: 5 }) }))).status, 200);
  assert.equal((await act(winnerUserId, bookingId, "arrive")).status, 200);
  for (const stage of ["ledgerEntry", "notificationDelivery"] as const) {
    const failedCompletion = await withFailedWrite(stage, () => act(winnerUserId, bookingId, "complete"));
    assert.equal(failedCompletion.status, 409);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).status, "ARRIVED");
    assert.equal((await db.driver.findUniqueOrThrow({ where: { userId: winnerUserId } })).status, "BUSY");
    assert.equal(await db.ledgerEntry.count({ where: { bookingId, entryType: "DRIVER_EARNING" } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "COMPLETED" } }), 0);
  }
  assert.equal((await act(winnerUserId, bookingId, "complete")).status, 200);
  assert.equal((await act(winnerUserId, bookingId, "complete")).status, 409);
  const finished = await db.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert.equal(finished.status, "COMPLETED");
  assert.equal(finished.pickupVerified, true);
  assert.equal(finished.otpVerified, true);
  assert.equal(await db.rewardEntry.count({ where: { bookingId } }), 0, "Test-money transport must not earn real reward value");
  const ledger = await db.ledgerEntry.findMany({ where: { bookingId } });
  assert.equal(ledger.reduce((sum, entry) => sum + entry.amountCents, 0), 0);
  assert.equal(new Set(ledger.map(entry => entry.reference)).size, ledger.length);
  const earning = ledger.find(entry => entry.entryType === "DRIVER_EARNING")!;
  assert.equal(earning.amountCents, -Math.round(quote.totalCents * 0.8));
  assert.equal(earning.driverId, assigned.driverId);
  assert.equal(await db.notification.count({ where: { userId: customerId, type: "TRIP_COMPLETED" } }), 1);
  assert.equal(await db.notificationDelivery.count({ where: { notification: { userId: customerId, type: "TRIP_COMPLETED" }, status: "PENDING" } }), 1);
  const dashboard = await earnings.GET(request(winnerUserId));
  assert.equal(dashboard.status, 200);
  const dashboardBody = await dashboard.json();
  assert.equal(dashboardBody.earnings.source, "ledger");
  assert.equal(dashboardBody.earnings.allTime.trips, 1);
  assert.equal(dashboardBody.earnings.allTime.net, -earning.amountCents / 100);
  const closed = await detail.GET(request(customerId), context(bookingId));
  assert.equal(closed.status, 200);
  const closedBody = await closed.json();
  assert.equal(closedBody.booking.driver.currentLat, undefined, "Finished trips do not retain another person's live location");
  assert.equal((await detail.GET(request(strangerId), context(bookingId))).status, 404);
  const ownerReceipt = await receiptRoute.GET(request(customerId), context(bookingId));
  assert.equal(ownerReceipt.status, 200);
  const { receipt } = await ownerReceipt.json();
  assert.equal(receipt.bookingId, bookingId);
  assert.equal(receipt.service, "RIDE");
  assert.equal(receipt.currency, "ZAR");
  assert.equal(receipt.status, "COMPLETED");
  assert.equal(receipt.paymentStatus, "PAID");
  assert.equal(receipt.totalCents, quote.totalCents);
  assert.equal(receipt.chargedCents, quote.totalCents);
  assert.equal(receipt.transportCents, quote.totalCents);
  assert.equal(receipt.creditAppliedCents, 0);
  assert.deepEqual(receipt.items, []);
  assert.deepEqual(receipt.fare, { version: quote.fare.version, baseCents: quote.fare.baseCents, distanceCents: quote.fare.distanceCents, minimumAdjustmentCents: quote.fare.minimumAdjustmentCents, totalCents: quote.fare.totalCents });
  assert.equal(receipt.paidAt, finished.paidAt!.toISOString());
  const completedEvent = await db.bookingEvent.findFirstOrThrow({ where: { bookingId, event: "COMPLETED" } });
  assert.equal(receipt.completedAt, completedEvent.createdAt.toISOString());
  assert.deepEqual(receipt.refund, { status: "NONE", amountCents: null });
  assert.equal(receipt.goodsRefundedCents, 0);
  assert.deepEqual(receipt.goodsRefunds, []);
  assert.deepEqual(receipt.substitutions, []);
  assert.deepEqual(Object.keys(receipt).sort(), ["bookingId", "chargedCents", "completedAt", "creditAppliedCents", "currency", "fare", "goodsRefundedCents", "goodsRefunds", "items", "paidAt", "paymentStatus", "refund", "service", "status", "substitutions", "totalCents", "transportCents"].sort(), "Receipt must expose only its declared contract");
  for (const actor of [strangerId, winnerUserId, loserUserId]) assert.equal((await receiptRoute.GET(request(actor), context(bookingId))).status, 404);
  assert.equal((await receiptRoute.GET(request(), context(bookingId))).status, 401);
  assert.equal((await ratingRoute.POST(request(undefined, { stars: 5 }), context(bookingId))).status, 401);
  assert.equal((await ratingRoute.GET(request(), context(bookingId))).status, 401);
  for (const actor of [strangerId, winnerUserId, loserUserId]) {
    assert.equal((await ratingRoute.POST(request(actor, { stars: 5 }), context(bookingId))).status, 404);
    assert.equal((await ratingRoute.GET(request(actor), context(bookingId))).status, 404);
  }
  for (const body of [{ stars: 0 }, { stars: 6 }, { stars: 1.5 }, { stars: "5" }, { stars: null }, { stars: 5, comment: "x".repeat(501) }, { stars: 5, userId: strangerId }]) {
    assert.equal((await ratingRoute.POST(request(customerId, body), context(bookingId))).status, 400);
  }
  assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "CUSTOMER_RATED" } }), 0);
  const ratings = await Promise.all(Array.from({ length: 3 }, () => ratingRoute.POST(request(customerId, { stars: 5, comment: "Synthetic verified journey feedback" }), context(bookingId))));
  assert.deepEqual(ratings.map(response => response.status), [200, 200, 200]);
  assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "CUSTOMER_RATED" } }), 1);
  assert.equal((await ratingRoute.POST(request(customerId, { stars: 4, comment: "Synthetic verified journey feedback" }), context(bookingId))).status, 400);
  const storedRating = (await (await ratingRoute.GET(request(customerId), context(bookingId))).json()).rating;
  assert.equal(storedRating.stars, 5);
  assert.equal(storedRating.comment, "Synthetic verified journey feedback");
  const ratingEvent = await db.bookingEvent.findFirstOrThrow({ where: { bookingId, event: "CUSTOMER_RATED" } });
  assert.equal(ratingEvent.actorId, customerId);
  assert.equal(storedRating.createdAt, ratingEvent.createdAt.toISOString());
});

test("actual completion handler rolls back an eligible synthetic reward failure, then grants once with the trip", async () => {
  // Explicit isolated policy fixture, NOT a paid live transaction. It models
  // the eligibility branch that testMode transport correctly never enters.
  const bookingId = `qa-ride-reward-${tag}`;
  bookingIds.push(bookingId);
  const driver = await db.driver.findUniqueOrThrow({ where: { userId: driverUserIds[0] } });
  await db.driver.update({ where: { id: driver.id }, data: { status: "BUSY", currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
  await db.booking.create({ data: { id: bookingId, userId: customerId, driverId: driver.id, type: "RIDE", status: "ARRIVED", paymentStatus: "PAID", paymentProvider: "stripe", total: 100, totalCents: 10000, pickup, dropoff, pickupVerified: true, otpVerified: true, aiAgentLog: { source: "synthetic-reward-policy-fixture-only", testMode: false } } });
  const { postSettlement } = await import("../../lib/ledger");
  await postSettlement(bookingId);
  const rewardNames = ["NOWWW_REWARDS_ENABLED", "NOWWW_REWARD_CASHBACK_RATE", "NOWWW_REWARD_WELCOME_CENTS", "NOWWW_REWARD_MISSION_CENTS"];
  const previous = rewardNames.map(name => process.env[name]);
  Object.assign(process.env, { NOWWW_REWARDS_ENABLED: "true", NOWWW_REWARD_CASHBACK_RATE: "0.01", NOWWW_REWARD_WELCOME_CENTS: "0", NOWWW_REWARD_MISSION_CENTS: "0" });
  try {
    assert.equal((await withFailedWrite("rewardEntry", () => act(driver.userId, bookingId, "complete"))).status, 409);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).status, "ARRIVED");
    assert.equal((await db.driver.findUniqueOrThrow({ where: { id: driver.id } })).status, "BUSY");
    assert.equal(await db.ledgerEntry.count({ where: { bookingId, entryType: "DRIVER_EARNING" } }), 0);
    assert.equal(await db.rewardEntry.count({ where: { bookingId } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "COMPLETED" } }), 0);
    assert.equal((await act(driver.userId, bookingId, "complete")).status, 200);
    assert.equal((await act(driver.userId, bookingId, "complete")).status, 409);
    assert.equal(await db.rewardEntry.count({ where: { reference: `cashback:${bookingId}`, amountCents: 100 } }), 1);
    assert.equal(await db.ledgerEntry.count({ where: { bookingId, entryType: "DRIVER_EARNING" } }), 1);
    assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId }, _sum: { amountCents: true } }))._sum.amountCents, 0);
  } finally {
    rewardNames.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
  }
});

test("actual earnings aggregates include the full completed paid cohort beyond the 20-row history page and bound the week window", async () => {
  // This independent ledger-backed cohort is a synthetic reporting fixture,
  // not evidence of 25 physical trips or provider payments.
  const driver = await db.driver.create({ data: { userId: earningsUserId, vehicle: "Synthetic reporting vehicle" } });
  const { postSettlement, postCompletion } = await import("../../lib/ledger");
  const now = Date.now();
  for (let i = 0; i < 25; i++) {
    const id = `qa-ride-cohort-${i}-${tag}`;
    bookingIds.push(id);
    await db.booking.create({ data: { id, userId: customerId, driverId: driver.id, type: "RIDE", status: "COMPLETED", paymentStatus: "PAID", paymentProvider: "synthetic-reporting-only", total: 100, totalCents: 10000, lifecycleUpdatedAt: new Date(i === 0 ? now - 8 * 86400000 : now - 1000), aiAgentLog: { source: "synthetic-reporting-only" } } });
    await postSettlement(id);
    await postCompletion(id, driver.id);
  }
  const response = await earnings.GET(request(earningsUserId));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.recent.length, 20);
  assert.deepEqual(body.earnings.allTime, { trips: 25, gross: 2500, net: 2000 });
  assert.deepEqual(body.earnings.week, { trips: 24, gross: 2400, net: 1920 });
  assert.equal(body.earnings.source, "ledger");
  assert.equal(body.earnings.cohort, "Completed trips with confirmed payment");
  assert.equal(new Date(body.earnings.weekWindow.to).getTime() - new Date(body.earnings.weekWindow.from).getTime(), 7 * 86400000);
  assert.equal(body.earnings.checkedAt, body.earnings.weekWindow.to);
  const balance = await db.ledgerEntry.groupBy({ by: ["bookingId"], where: { booking: { driverId: driver.id } }, _sum: { amountCents: true } });
  assert.equal(balance.length, 25);
  assert.ok(balance.every(row => row._sum.amountCents === 0));
});
