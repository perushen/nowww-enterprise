import "next/dist/server/node-environment-baseline.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { NextRequest } from "next/server";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createRequestStoreForAPI } from "next/dist/server/async-storage/request-store.js";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external.js";
import { workAsyncStorage, type WorkStore } from "next/dist/server/app-render/work-async-storage.external.js";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.VERCEL_ENV;
const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL, previousKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://ride-atomic-auth.example.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_ci_only" });

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: destination.toString() }) });
const globals = globalThis as unknown as { prisma?: unknown };
const previousDb = globals.prisma;
const originalFetch = globalThis.fetch;
const actorIds: string[] = [], bookingIds: string[] = [];
let subject: { id: string; email: string };
let authCalls = 0;
let holdClaim: (() => Promise<void>) | undefined;
let onboardingLock: (() => void) | undefined;

// An isolated auth-provider response, not proof of production authentication.
// Unexpected destinations fail rather than reaching any provider.
globalThis.fetch = async input => {
  const url = new URL(String(input));
  assert.equal(url.origin, "https://ride-atomic-auth.example.invalid");
  assert.equal(url.pathname, "/auth/v1/user");
  authCalls++;
  return new Response(JSON.stringify({ ...subject, aud: "authenticated", role: "authenticated", email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }), { headers: { "content-type": "application/json" } });
};

globals.prisma = new Proxy(db, {
  get(target, key) {
    if (key === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => db.$transaction(tx => work(new Proxy(tx, {
      get(transaction, property) {
        if (property === "booking") return new Proxy(transaction.booking, { get(delegate, method) {
          if (method === "updateMany") return async (args: Prisma.BookingUpdateManyArgs) => {
            if (args.data.status === "ASSIGNED" && args.where?.driverId === null && holdClaim) { const pause = holdClaim; holdClaim = undefined; await pause(); }
            return delegate.updateMany(args);
          };
          const value = Reflect.get(delegate, method); return typeof value === "function" ? value.bind(delegate) : value;
        } });
        if (property === "$queryRaw") return (strings: TemplateStringsArray, ...values: unknown[]) => {
          if (strings.join(" ").includes('FROM "Driver"') && onboardingLock) { const reached = onboardingLock; onboardingLock = undefined; reached(); }
          return transaction.$queryRaw(strings, ...values);
        };
        const value = Reflect.get(transaction, property); return typeof value === "function" ? value.bind(transaction) : value;
      },
    })), { timeout: 15000 });
    const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
  },
});
const register = await import("../../app/api/auth/register/route");
const jobs = await import("../../app/api/drivers/jobs/route");

after(async () => {
  globalThis.fetch = originalFetch; globals.prisma = previousDb;
  if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
  if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
  try {
    await db.conversation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await db.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await db.driver.deleteMany({ where: { userId: { in: actorIds } } });
    await db.user.deleteMany({ where: { id: { in: actorIds } } });
    await db.rateLimitCounter.deleteMany({ where: { key: { startsWith: "auth:ip:driver-onboarding-ci-" } } });
  } finally { await db.$disconnect(); }
});

async function actor(driver = true) {
  const id = randomUUID(); subject = { id: randomUUID(), email: `${id}@example.invalid` };
  const user = await db.user.create({ data: { id, supabaseId: subject.id, name: "Synthetic onboarding CI driver", email: subject.email, phone: `+2782${String(Date.now()).slice(-7)}`, role: driver ? "DRIVER" : "USER" } });
  actorIds.push(user.id);
  const car = driver ? await db.driver.create({ data: { userId: user.id, vehicle: "Synthetic Toyota CI123", plate: "CI123", vehicleMake: "Toyota", vehicleModel: "Corolla", vehicleYear: 2020, vehicleColour: "White", rideProduct: "go", approvalStatus: "APPROVED", status: "ONLINE", currentLat: -33.92, currentLng: 18.42, locationUpdatedAt: new Date(), locationAccuracy: 10 } }) : null;
  return { user, car };
}

function authenticated(path: string, body: unknown, handler: (request: Request) => Promise<Response>) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: subject.id, aud: "authenticated", iat: now, exp: now + 3600 })}.synthetic-fixture-signature`;
  const cookie = "base64-" + encode({ access_token: token, refresh_token: "synthetic-refresh-only", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user: subject });
  const request = new NextRequest(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `driver-onboarding-ci-${subject.id}`, cookie: `sb-ride-atomic-auth-auth-token=${cookie}` }, body: JSON.stringify(body) });
  const store = createRequestStoreForAPI(request, { pathname: path, search: "" }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
  return workAsyncStorage.run({ route: path, page: `${path}/route`, isStaticGeneration: false } as WorkStore, () => workUnitAsyncStorage.run(store, () => handler(request)));
}

const application = (user: { email: string; phone: string }) => ({ email: user.email, name: "Synthetic updated CI profile", phone: user.phone, city: "Synthetic CI city", role: "DRIVER", vehicle: "Synthetic different car CI999", rideProduct: "xl", onboarding: { make: "Honda", model: "CI van", year: "2024", plate: "CI999", color: "Blue", documents: { id: true, license: true } } });
function latch() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }

test("PostgreSQL authenticated re-onboarding cannot change car, category or profile during any active assignment even when ONLINE", async () => {
  const { user, car } = await actor();
  const booking = await db.booking.create({ data: { userId: user.id, driverId: car!.id, type: "RIDE", status: "ASSIGNED", paymentStatus: "PAID", total: 100, totalCents: 10000 } }); bookingIds.push(booking.id);
  for (const status of ["ASSIGNED", "IN_PROGRESS", "ARRIVED"] as const) {
    await db.booking.update({ where: { id: booking.id }, data: { status } });
    assert.equal((await authenticated("/api/auth/register", application(user), register.POST)).status, 409);
    const unchanged = await db.driver.findUniqueOrThrow({ where: { id: car!.id } });
    assert.equal(unchanged.vehicle, car!.vehicle); assert.equal(unchanged.plate, "CI123"); assert.equal(unchanged.rideProduct, "go"); assert.equal(unchanged.approvalStatus, "APPROVED");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).name, user.name);
  }
  assert.ok(authCalls >= 3, "The real registration auth branch must run");
});

test("PostgreSQL registration waits for a concurrent claim, then rolls back the attempted car and profile change", async () => {
  const { user, car } = await actor();
  const booking = await db.booking.create({ data: { userId: user.id, type: "RIDE", status: "PENDING", paymentStatus: "PAID", total: 100, totalCents: 10000, dispatchReady: true, pickup: { address: "Synthetic CI pickup", lat: -33.92, lng: 18.42 }, dropoff: { address: "Synthetic CI destination", lat: -33.93, lng: 18.45 }, aiAgentLog: { productId: "go", testMode: true } } }); bookingIds.push(booking.id);
  const entered = latch(), registering = latch(), resume = latch();
  holdClaim = async () => { entered.resolve(); await resume.promise; };
  const accepting = authenticated("/api/drivers/jobs", { bookingId: booking.id, action: "accept" }, jobs.POST);
  await Promise.race([entered.promise, accepting.then(() => { throw new Error("Claim did not reach its driver lock"); })]);
  onboardingLock = () => registering.resolve();
  const updating = authenticated("/api/auth/register", application(user), register.POST);
  await Promise.race([registering.promise, updating.then(() => { throw new Error("Registration did not reach its driver lock"); })]);
  resume.resolve();
  assert.equal((await accepting).status, 200); assert.equal((await updating).status, 409);
  assert.equal((await db.driver.findUniqueOrThrow({ where: { id: car!.id } })).vehicle, car!.vehicle);
  const meta = (await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).aiAgentLog as Prisma.JsonObject;
  assert.equal((meta.vehicleIdentity as Prisma.JsonObject).plate, "CI123");
});

test("PostgreSQL a new application remains offline and submitted, while an idle changed approved car returns to review", async () => {
  const fresh = await actor(false);
  assert.equal((await authenticated("/api/auth/register", application(fresh.user), register.POST)).status, 201);
  const submitted = await db.driver.findUniqueOrThrow({ where: { userId: fresh.user.id } });
  assert.equal(submitted.status, "OFFLINE"); assert.equal(submitted.approvalStatus, "SUBMITTED"); assert.equal(submitted.plate, "CI999");
  const idle = await actor();
  assert.equal((await authenticated("/api/auth/register", application(idle.user), register.POST)).status, 201);
  const reviewed = await db.driver.findUniqueOrThrow({ where: { userId: idle.user.id } });
  assert.equal(reviewed.status, "OFFLINE"); assert.equal(reviewed.approvalStatus, "SUBMITTED"); assert.equal(reviewed.rideProduct, "xl");
});
