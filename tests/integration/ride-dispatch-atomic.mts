import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: unknown };
const original = globals.prisma;
const users: string[] = [], bookings: string[] = [];
const pickup = { address: "Synthetic CI pickup, never an operational participant", lat: -33.92, lng: 18.42 };
const dropoff = { address: "Synthetic CI destination", lat: -33.93, lng: 18.45 };

type Hooks = { settlement?: () => Promise<void>; afterClaimCommit?: () => Promise<void>; beforeClaimBooking?: () => Promise<void>; beforeDriverConfigLock?: () => void; afterStageWrite?: () => Promise<void>; failJobWithCode?: boolean; failLedger?: boolean; failOutbox?: boolean };
let hooks: Hooks = {};

function wrap(client: Prisma.TransactionClient | PrismaClient, claim?: { committed: boolean }): Prisma.TransactionClient {
  return new Proxy(client, {
    get(target, key) {
      const delegate = Reflect.get(target, key);
      if (["dispatchOffer", "ledgerEntry", "notificationDelivery", "booking", "driver"].includes(String(key))) return new Proxy(delegate, {
        get(model, method) {
          const value = Reflect.get(model, method);
          if (typeof value !== "function") return value;
          return async (...args: unknown[]) => {
            const input = args[0] as { data?: { status?: string }; where?: { id?: string; vehicle?: string; driverId?: string | null } };
            if (key === "dispatchOffer" && method === "updateMany" && input.data?.status === "ACCEPTED" && hooks.settlement) {
              const pause = hooks.settlement; hooks.settlement = undefined; await pause();
            }
            if (key === "ledgerEntry" && method === "createMany" && hooks.failLedger) throw new Error("Injected CI ledger failure");
            if (key === "notificationDelivery" && method === "createMany" && hooks.failOutbox) throw new Error("Injected CI outbox failure");
            if (key === "booking" && method === "updateMany" && input.data?.status === "ASSIGNED" && input.where?.driverId === null && hooks.beforeClaimBooking) {
              const pause = hooks.beforeClaimBooking; hooks.beforeClaimBooking = undefined; await pause();
            }
            if (key === "driver" && method === "updateMany" && input.where?.vehicle && hooks.beforeDriverConfigLock) {
              const started = hooks.beforeDriverConfigLock; hooks.beforeDriverConfigLock = undefined; started();
            }
            if (key === "booking" && method === "updateMany" && input.data?.status === "IN_PROGRESS" && hooks.failJobWithCode) throw new Error("Handover code 123456 cannot be verified");
            const result = await value.apply(model, args);
            if (claim && key === "booking" && method === "updateMany" && input.data?.status === "ASSIGNED" && (result as { count: number }).count) claim.committed = true;
            if (key === "booking" && method === "updateMany" && input.data?.status === "IN_PROGRESS" && hooks.afterStageWrite) {
              const pause = hooks.afterStageWrite; hooks.afterStageWrite = undefined; await pause();
            }
            return result;
          };
        },
      });
      return typeof delegate === "function" ? delegate.bind(target) : delegate;
    },
  }) as Prisma.TransactionClient;
}

globals.prisma = new Proxy(db, {
  get(target, key) {
    if (key === "$transaction") return async (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
      const claim = { committed: false };
      const result = await db.$transaction(tx => work(wrap(tx, claim)), { timeout: 15000 });
      if (claim.committed && hooks.afterClaimCommit) {
        const pause = hooks.afterClaimCommit; hooks.afterClaimCommit = undefined; await pause();
      }
      return result;
    };
    return Reflect.get(wrap(target), key);
  },
});
const jobs = await import("../../app/api/drivers/jobs/route");
const me = await import("../../app/api/drivers/me/route");
const dispatch = await import("../../lib/dispatch-offers");
const { resetRateLimits } = await import("../../lib/rate-limit");
const otpRoute = await import("../../app/api/bookings/[id]/otp/route");
const { initializeHandoverCodes } = await import("../../lib/otp");

async function cleanupFixtures() {
  await db.conversation.deleteMany({ where: { bookingId: { in: bookings } } });
  await db.booking.deleteMany({ where: { id: { in: bookings } } });
  await db.driver.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  bookings.length = 0; users.length = 0;
}

after(async () => {
  hooks = {}; globals.prisma = original;
  try { await cleanupFixtures(); }
  finally { await db.$disconnect(); }
});

async function fixture(threeDrivers = false, type: "RIDE" | "DELIVERY" = "RIDE") {
  hooks = {}; resetRateLimits();
  await cleanupFixtures();
  const id = randomUUID();
  const people = await Promise.all(["customer", "a", "b", ...(threeDrivers ? ["c"] : [])].map(label => db.user.create({ data: {
    id: `ride-atomic-${id}-${label}`, name: `Synthetic ride atomic CI ${label}`, email: `${id}-${label}@example.invalid`, phone: `ride-atomic-ci-${id}-${label}`, role: label === "customer" ? "USER" : "DRIVER",
  } })));
  users.push(...people.map(p => p.id));
  const drivers = await Promise.all(people.slice(1).map(person => db.driver.create({ data: {
    userId: person.id, vehicle: "Synthetic Toyota Corolla White CI123", plate: "CI123", vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleColour: "White", vehicleYear: 2020,
    rideProduct: "go", status: "ONLINE", approvalStatus: "APPROVED", currentLat: pickup.lat, currentLng: pickup.lng, locationAccuracy: 10, locationUpdatedAt: new Date(),
  } })));
  const booking = await db.booking.create({ data: {
    userId: people[0].id, type, total: 100, totalCents: 10000, currency: "zar", status: "PENDING", paymentStatus: "PAID", paymentProvider: "synthetic-ci-only", paidAt: new Date(),
    dispatchReady: true, fulfillment: "delivery", pickup, dropoff, otpCode: "123456", pickupCode: type === "DELIVERY" ? "654321" : null, aiAgentLog: { productId: "go", transportCents: 10000, testMode: true },
  } });
  bookings.push(booking.id);
  await db.dispatchOffer.createMany({ data: drivers.slice(0, 2).map(driver => ({ bookingId: booking.id, driverId: driver.id, wave: 1, expiresAt: new Date(Date.now() + 45000) })) });
  await db.booking.update({ where: { id: booking.id }, data: { dispatchWave: 1, dispatchOpenedAt: new Date(Date.now() - 1000) } });
  return { booking, drivers, people };
}

const request = (actor: string, body: unknown) => new Request("http://localhost/api/drivers/jobs", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": actor }, body: JSON.stringify(body) });
const act = (actor: string, bookingId: string, action: string, otp?: string) => jobs.POST(request(actor, { bookingId, action, otp }));
function latch() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }

test("PostgreSQL two-driver claims retain one assignment, one BUSY driver and settled offers", async () => {
  const { booking, drivers, people } = await fixture();
  const responses = await Promise.all(drivers.map(driver => act(driver.userId, booking.id, "accept")));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const assigned = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(assigned.status, "ASSIGNED");
  assert.equal(await db.driver.count({ where: { id: { in: drivers.map(d => d.id) }, status: "BUSY" } }), 1);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: booking.id, status: "ACCEPTED" } }), 1);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: booking.id, status: "SUPERSEDED" } }), 1);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: booking.id, event: "DRIVER_ASSIGNED" } }), 1);
  assert.equal(await db.notification.count({ where: { userId: people[0].id, type: "DRIVER_ASSIGNED" } }), 1);
  assert.equal((assigned.aiAgentLog as Prisma.JsonObject).vehicleIdentity && ((assigned.aiAgentLog as Prisma.JsonObject).vehicleIdentity as Prisma.JsonObject).plate, "CI123");
});

test("PostgreSQL assignment remains uncommitted during delayed offer settlement and release cannot create a competing wave", async () => {
  const { booking, drivers } = await fixture();
  const entered = latch(), resume = latch();
  hooks.settlement = async () => { entered.resolve(); await resume.promise; };
  const accepting = act(drivers[0].userId, booking.id, "accept");
  await entered.promise;
  try {
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "PENDING", "assignment must not commit ahead of its offers");
    assert.equal((await act(drivers[0].userId, booking.id, "cancel")).status, 403);
    assert.equal((await dispatch.openWave(booking.id)).reason, "a wave is still live");
  } finally { resume.resolve(); }
  assert.equal((await accepting).status, 200);
  assert.equal((await act(drivers[0].userId, booking.id, "cancel")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "PENDING");
  assert.ok(await db.dispatchOffer.count({ where: { bookingId: booking.id, wave: 2, status: "OFFERED" } }));
});

test("PostgreSQL release while accept response is delayed preserves the new wave and payment", async () => {
  const { booking, drivers } = await fixture();
  const entered = latch(), resume = latch();
  hooks.afterClaimCommit = async () => { entered.resolve(); await resume.promise; };
  const accepting = act(drivers[0].userId, booking.id, "accept");
  await entered.promise;
  try {
    assert.equal((await act(drivers[0].userId, booking.id, "cancel")).status, 200);
    assert.ok(await db.dispatchOffer.count({ where: { bookingId: booking.id, wave: 2, status: "OFFERED" } }));
  } finally { resume.resolve(); }
  assert.equal((await accepting).status, 200);
  const released = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(released.status, "PENDING"); assert.equal(released.paymentStatus, "PAID"); assert.equal(released.totalCents, 10000);
  assert.ok(await db.dispatchOffer.count({ where: { bookingId: booking.id, wave: 2, status: "OFFERED" } }), "old acceptance must never supersede requeue offers");
});

test("PostgreSQL completion ledger or outbox failure rolls back completion, availability, event and money", async () => {
  const { booking, drivers, people } = await fixture();
  assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  assert.equal((await act(drivers[0].userId, booking.id, "start", "123456")).status, 200);
  await db.driver.update({ where: { id: drivers[0].id }, data: { currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
  assert.equal((await act(drivers[0].userId, booking.id, "arrive")).status, 200);
  // An inert, unrouteable CI token exercises the real durable outbox path.
  // No push sender is invoked anywhere in this suite.
  await db.pushDevice.create({ data: { userId: people[0].id, platform: "ANDROID", token: `synthetic-ci-not-a-provider-token-${randomUUID()}` } });
  for (const fail of ["failLedger", "failOutbox"] as const) {
    hooks[fail] = true;
    try { assert.equal((await act(drivers[0].userId, booking.id, "complete")).status, 409); }
    finally { hooks[fail] = false; }
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "ARRIVED");
    assert.equal((await db.driver.findUniqueOrThrow({ where: { id: drivers[0].id } })).status, "BUSY");
    assert.equal(await db.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: booking.id, event: "COMPLETED" } }), 0);
    assert.equal(await db.notification.count({ where: { userId: people[0].id, type: "TRIP_COMPLETED" } }), 0);
    assert.equal(await db.notificationDelivery.count({ where: { notification: { userId: people[0].id } } }), 0);
  }
  assert.equal((await act(drivers[0].userId, booking.id, "complete")).status, 200);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "COMPLETED");
  assert.equal(await db.ledgerEntry.count({ where: { bookingId: booking.id } }), 3);
  assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: booking.id }, _sum: { amountCents: true } }))._sum.amountCents, 0);
});

test("PostgreSQL active assignments prevent car or category changes even when driver availability is out of sync", async () => {
  const { booking, drivers } = await fixture();
  assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  for (const status of ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] as const) {
    await db.booking.update({ where: { id: booking.id }, data: { status } });
    await db.driver.update({ where: { id: drivers[0].id }, data: { status: "ONLINE" } });
    for (const change of [{ vehicle: "Different synthetic car" }, { rideProduct: "xl" }]) {
      const response = await me.PATCH(request(drivers[0].userId, change));
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /current job/);
      assert.equal((await db.driver.findUniqueOrThrow({ where: { id: drivers[0].id } })).approvalStatus, "APPROVED");
    }
  }
});

test("PostgreSQL widened waves reach untried drivers, honor database timestamps and stop repeating declined or expired offers", async () => {
  const { booking, drivers } = await fixture(true);
  await db.driver.update({ where: { id: drivers[2].id }, data: { currentLat: pickup.lat + 0.18 } });
  await db.dispatchOffer.deleteMany({ where: { bookingId: booking.id } });
  await db.booking.update({ where: { id: booking.id }, data: { dispatchWave: 0, dispatchOpenedAt: null } });
  assert.equal((await dispatch.openWave(booking.id)).offered, 2);
  for (const driver of drivers.slice(0, 2)) assert.equal((await act(driver.userId, booking.id, "decline")).status, 200);
  assert.equal((await dispatch.openWave(booking.id)).offered, 1);
  assert.deepEqual((await db.dispatchOffer.findMany({ where: { bookingId: booking.id, wave: 2 } })).map(o => o.driverId), [drivers[2].id]);
  await db.dispatchOffer.updateMany({ where: { bookingId: booking.id, wave: 2 }, data: { status: "EXPIRED", expiresAt: new Date(Date.now() - 1), respondedAt: new Date() } });
  const exhausted = await dispatch.openWave(booking.id);
  assert.equal(exhausted.offered, 0);
  assert.match(exhausted.reason, /no eligible driver/);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: booking.id } }), 3);
  assert.equal(await db.notification.count({ where: { userId: { in: drivers.map(d => d.userId) }, type: "JOB_OFFER" } }), 3);
});

test("PostgreSQL a failed offer outbox rolls back wave advancement, offers and dispatch history together", async () => {
  const { booking, drivers } = await fixture();
  await db.dispatchOffer.deleteMany({ where: { bookingId: booking.id } });
  await db.booking.update({ where: { id: booking.id }, data: { dispatchWave: 0, dispatchOpenedAt: null } });
  await db.pushDevice.create({ data: { userId: drivers[0].userId, platform: "ANDROID", token: `synthetic-ci-not-a-provider-token-${randomUUID()}` } });
  hooks.failOutbox = true;
  try { await assert.rejects(dispatch.openWave(booking.id), /Injected CI outbox failure/); }
  finally { hooks.failOutbox = false; }
  const unchanged = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(unchanged.dispatchWave, 0); assert.equal(unchanged.dispatchOpenedAt, null);
  assert.equal(await db.dispatchOffer.count({ where: { bookingId: booking.id } }), 0);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: booking.id, event: "DISPATCH_OPENED" } }), 0);
  assert.equal(await db.notification.count({ where: { userId: { in: drivers.map(d => d.userId) } } }), 0);
});

test("PostgreSQL ride and parcel handover codes enforce wrong-attempt lockout and expiry, then stage renewal permits legitimate progress", async () => {
  for (const type of ["RIDE", "DELIVERY"] as const) {
    const { booking, drivers, people } = await fixture(false, type);
    const code = type === "RIDE" ? "123456" : "654321";
    await db.booking.update({ where: { id: booking.id }, data: { aiAgentLog: initializeHandoverCodes(booking.aiAgentLog, booking) } });
    assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
    for (let attempt = 0; attempt < 5; attempt++) assert.equal((await act(drivers[0].userId, booking.id, "start", "000000")).status, 400);
    assert.equal((await act(drivers[0].userId, booking.id, "start", code)).status, 429);
    const held = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    await db.booking.update({ where: { id: booking.id }, data: {
      otpAttempts: 0, lifecycleUpdatedAt: new Date(Date.now() - 120000),
      aiAgentLog: initializeHandoverCodes(held.aiAgentLog, held, new Date(Date.now() - 3600000)),
    } });
    const expired = await act(drivers[0].userId, booking.id, "start", code);
    assert.equal(expired.status, 409); assert.match((await expired.json()).error, /expired/);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "ASSIGNED");
    const ctx = { params: Promise.resolve({ id: booking.id }) };
    assert.equal((await otpRoute.POST(request(drivers[0].userId, { action: "resend", stage: "pickup" }), ctx)).status, 403);
    const rotated = await Promise.all([0, 1].map(() => otpRoute.POST(request(people[0].id, { action: "resend", stage: "pickup" }), ctx)));
    assert.deepEqual(rotated.map(r => r.status).sort(), [200, 429]);
    const renewed = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    const freshCode = type === "RIDE" ? renewed.otpCode! : renewed.pickupCode!;
    assert.notEqual(freshCode, code);
    assert.equal((await act(drivers[0].userId, booking.id, "start", code)).status, 400);
    assert.equal((await act(drivers[0].userId, booking.id, "start", freshCode)).status, 200);
    await db.driver.update({ where: { id: drivers[0].id }, data: { currentLat: dropoff.lat, currentLng: dropoff.lng, locationUpdatedAt: new Date() } });
    assert.equal((await act(drivers[0].userId, booking.id, "arrive")).status, 200);
    if (type === "DELIVERY") {
      assert.equal((await act(drivers[0].userId, booking.id, "complete", "123456")).status, 409, "pickup renewal must not extend the recipient code");
      await db.booking.update({ where: { id: booking.id }, data: { lifecycleUpdatedAt: new Date(Date.now() - 120000) } });
      assert.equal((await otpRoute.POST(request(people[0].id, { action: "resend", stage: "delivery" }), ctx)).status, 200);
      const delivery = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
      assert.equal((await act(drivers[0].userId, booking.id, "complete", "123456")).status, 400);
      assert.equal((await act(drivers[0].userId, booking.id, "complete", delivery.otpCode!)).status, 200);
    } else assert.equal((await act(drivers[0].userId, booking.id, "complete")).status, 200);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "COMPLETED");
    const metadata = JSON.stringify((await db.bookingEvent.findMany({ where: { bookingId: booking.id } })).map(e => e.metadata));
    assert.equal(metadata.includes("123456"), false); assert.equal(metadata.includes("654321"), false);
  }
});

test("PostgreSQL failed renewal outbox leaves the original code, timing and attempts unchanged", async () => {
  const { booking, people } = await fixture();
  await db.booking.update({ where: { id: booking.id }, data: { otpAttempts: 5, lifecycleUpdatedAt: new Date(Date.now() - 120000), aiAgentLog: initializeHandoverCodes(booking.aiAgentLog, booking, new Date(Date.now() - 3600000)) } });
  const before = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  await db.pushDevice.create({ data: { userId: people[0].id, platform: "ANDROID", token: `synthetic-ci-not-a-provider-token-${randomUUID()}` } });
  hooks.failOutbox = true;
  try {
    const response = await otpRoute.POST(request(people[0].id, { action: "resend" }), { params: Promise.resolve({ id: booking.id }) });
    assert.equal(response.status, 409);
  } finally { hooks.failOutbox = false; }
  const unchanged = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(unchanged.otpCode, before.otpCode); assert.equal(unchanged.otpAttempts, 5);
  assert.deepEqual(unchanged.aiAgentLog, before.aiAgentLog); assert.deepEqual(unchanged.lifecycleUpdatedAt, before.lifecycleUpdatedAt);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: booking.id, event: "HANDOVER_CODE_REISSUED" } }), 0);
  assert.equal(await db.notification.count({ where: { userId: people[0].id, type: "OTP_RESEND" } }), 0);
});

test("PostgreSQL expiry during the locked pickup transition rolls the stage back", async () => {
  const { booking, drivers } = await fixture();
  assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  const expiresAt = Date.now() + 1500;
  const current = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  const meta = current.aiAgentLog as Prisma.JsonObject;
  await db.booking.update({ where: { id: booking.id }, data: { aiAgentLog: { ...meta, handoverCodes: { pickup: { issuedAt: new Date().toISOString(), expiresAt: new Date(expiresAt).toISOString() } } } } });
  const entered = latch(), resume = latch();
  hooks.afterStageWrite = async () => { entered.resolve(); await resume.promise; };
  const starting = act(drivers[0].userId, booking.id, "start", "123456");
  await Promise.race([entered.promise, starting.then(() => { throw new Error("Pickup did not reach its locked stage write"); })]);
  try { await new Promise(done => setTimeout(done, Math.max(0, expiresAt - Date.now() + 10))); }
  finally { resume.resolve(); }
  const response = await starting;
  assert.equal(response.status, 409); assert.match((await response.json()).error, /expired/);
  const unchanged = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(unchanged.status, "ASSIGNED"); assert.equal(unchanged.pickupVerified, false); assert.equal(unchanged.otpVerified, false);
  assert.equal(await db.bookingEvent.count({ where: { bookingId: booking.id, event: "TRIP_STARTED" } }), 0);
});

test("handover database failures return and log no raw code even when diagnostics quote it", async () => {
  const { booking, drivers } = await fixture();
  assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  const logged: string[] = [], originalError = console.error;
  hooks.failJobWithCode = true;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(" ")); };
  try {
    const response = await act(drivers[0].userId, booking.id, "start", "123456");
    assert.equal(response.status, 409);
    assert.equal(JSON.stringify(await response.json()).includes("123456"), false);
    assert.equal(logged.join(" ").includes("123456"), false);
  } finally { hooks.failJobWithCode = false; console.error = originalError; }
});

test("PostgreSQL concurrent wrong guesses consume exactly five attempts under the booking lock", async () => {
  const { booking, drivers } = await fixture();
  assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  const responses = await Promise.all(Array.from({ length: 12 }, () => act(drivers[0].userId, booking.id, "start", "000000")));
  assert.equal(responses.filter(r => r.status === 400).length, 5);
  assert.equal(responses.filter(r => r.status === 429).length, 7);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).otpAttempts, 5);
  const events = await db.bookingEvent.findMany({ where: { bookingId: booking.id, event: "HANDOVER_CODE_REJECTED" } });
  assert.deepEqual(events.map(e => (e.metadata as Prisma.JsonObject).attempts).sort(), [1, 2, 3, 4, 5]);
  assert.equal((await act(drivers[0].userId, booking.id, "start", "123456")).status, 429);
});

test("PostgreSQL a config write that reads ONLINE before a claim commits cannot change the assigned car", async () => {
  const { booking, drivers } = await fixture();
  const claimEntered = latch(), configEntered = latch(), resume = latch();
  hooks.beforeClaimBooking = async () => { claimEntered.resolve(); await resume.promise; };
  const accepting = act(drivers[0].userId, booking.id, "accept");
  await claimEntered.promise;
  hooks.beforeDriverConfigLock = () => configEntered.resolve();
  const configuring = me.PATCH(request(drivers[0].userId, { vehicle: "Different synthetic car" }));
  await Promise.race([configEntered.promise, configuring.then(() => { throw new Error("Configuration did not reach its driver lock"); })]);
  resume.resolve();
  assert.equal((await accepting).status, 200);
  assert.equal((await configuring).status, 400);
  const driver = await db.driver.findUniqueOrThrow({ where: { id: drivers[0].id } });
  assert.equal(driver.status, "BUSY"); assert.equal(driver.vehicle, drivers[0].vehicle); assert.equal(driver.approvalStatus, "APPROVED");
  const meta = (await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).aiAgentLog as Prisma.JsonObject;
  assert.equal((meta.vehicleIdentity as Prisma.JsonObject).vehicle, drivers[0].vehicle);
});

test("PostgreSQL live claim fails closed without approved coverage and enforces both endpoints and driver position", async () => {
  const { booking, drivers } = await fixture();
  const geometry = process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON, approval = process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
  await db.booking.update({ where: { id: booking.id }, data: { aiAgentLog: { productId: "go", transportCents: 10000, testMode: false } } });
  try {
    delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED;
    assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 409);
    // Pure synthetic test coverage; this flag never leaves this test process.
    process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = JSON.stringify({ type: "Polygon", coordinates: [[[18.4, -33.95], [18.5, -33.95], [18.5, -33.9], [18.4, -33.9], [18.4, -33.95]]] });
    process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = "true";
    await db.booking.update({ where: { id: booking.id }, data: { dropoff: { ...dropoff, lat: -33.96 } } });
    assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 409);
    await db.booking.update({ where: { id: booking.id }, data: { dropoff } });
    await db.driver.update({ where: { id: drivers[0].id }, data: { currentLat: -33.96, locationUpdatedAt: new Date() } });
    assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 409);
    assert.equal((await db.driver.findUniqueOrThrow({ where: { id: drivers[0].id } })).status, "ONLINE");
    await db.driver.update({ where: { id: drivers[0].id }, data: { currentLat: pickup.lat, locationUpdatedAt: new Date() } });
    assert.equal((await act(drivers[0].userId, booking.id, "accept")).status, 200);
  } finally {
    if (geometry === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON = geometry;
    if (approval === undefined) delete process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED; else process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED = approval;
  }
});
