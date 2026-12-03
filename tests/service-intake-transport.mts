import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import type { TransportQuote } from "../lib/transport";
import type { ServiceIntakeScope } from "../lib/service-intake-policy";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED: "false", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_intake_controlled_no_provider_calls", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.intake_controlled_no_provider_calls", NOAH_QUOTE_SECRET: "controlled-intake-test-only-quote-secret", NOWWW_PARCEL_ENABLED: "true", NOWWW_PARCEL_SUPPORTED_SIZES: "small", NOWWW_PARCEL_POLICY_VERSION: "controlled-only", NOWWW_PARCEL_SERVICE_POLICY: "Controlled test parcel policy, not approved operating policy" });
let controls: Array<{ scope: ServiceIntakeScope; accepting: boolean; revision: number; reason: string }>;
let saved: Array<{ id: string; userId: string; type: string; status: string }>;
let trace: string[];
let routing: number;
let beforeTransaction: (() => void) | undefined;
let afterAdvisory: (() => void) | undefined;
let afterPriorRead: (() => void) | undefined;
let intakeReadFailure: string | undefined;
let intakeLockFailure: string | undefined;
let transaction = false;
const pickup = { address: "Controlled pickup", lat: 1, lng: 1 }, dropoff = { address: "Controlled destination", lat: 1.01, lng: 1.01 };
const parcel = { version: 1, senderName: "Controlled Sender", recipientName: "Controlled Recipient", pickupInstructions: "At the gate", dropoffInstructions: "At reception", description: "Sealed test box", size: "small", handlingInstructions: "Keep upright", contactDisclosureConsent: false, policyVersion: "controlled-only", policyAccepted: true };
const db = {
  transportRecoveryRequest: { findUnique: async () => null, updateMany: async () => ({ count: 0 }) },
  serviceIntakeControl: { findMany: async ({ where, select }: { where: { scope: { in: ServiceIntakeScope[] } }; select: object }) => { assert.deepEqual(select, { scope: true, accepting: true, revision: true }); trace.push(`read:${where.scope.in.join(",")}`); if (intakeReadFailure) throw new Error(intakeReadFailure); return controls.filter(row => where.scope.in.includes(row.scope)); } },
  driver: { findMany: async () => [{ id: "general", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(), locationAccuracy: 5, user: { documents: [] } }] },
  booking: {
    findUnique: async ({ where }: { where: { id: string } }) => { const prior = saved.find(row => row.id === where.id) ?? null; if (transaction) { trace.push("prior-read"); afterPriorRead?.(); } return prior; },
    create: async ({ data }: { data: { id: string; userId: string; type: string } }) => { trace.push("insert-booking"); const row = { ...data, status: "PENDING" }; saved.push(row); return row; },
  }, bookingEvent: { create: async () => { trace.push("event"); return {}; } },
  $executeRaw: async () => { trace.push("advisory"); afterAdvisory?.(); return 1; },
  $queryRaw: async (_sql: TemplateStringsArray, scope: unknown) => { trace.push(`lock-intake:${scope}`); if (intakeLockFailure) throw new Error(intakeLockFailure); return controls.filter(row => row.scope === scope); },
  $transaction: async <T,>(work: (tx: unknown) => Promise<T>) => { beforeTransaction?.(); transaction = true; try { return await work(db); } finally { transaction = false; } },
};
Object.assign(globalThis, { prisma: db });
const { prepareTransport, confirmTransport, signTransport, verifyTransport } = await import("../lib/transport");
const { ValidationError } = await import("../lib/validate");
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => { assert.equal(new URL(String(input)).hostname, "api.mapbox.com"); routing++; return Response.json({ routes: [{ distance: 2000, duration: 300, geometry: { type: "LineString", coordinates: [[1, 1], [1.01, 1.01]] } }] }); };
test.after(() => { globalThis.fetch = originalFetch; });
beforeEach(() => { controls = (["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] as const).map(scope => ({ scope, accepting: true, revision: 0, reason: "PRIVATE OPERATOR REASON" })); saved = []; trace = []; routing = 0; beforeTransaction = undefined; afterAdvisory = undefined; afterPriorRead = undefined; intakeReadFailure = undefined; intakeLockFailure = undefined; transaction = false; });
function pause(scope: ServiceIntakeScope) { controls.find(row => row.scope === scope)!.accepting = false; }
const quote = (service: "RIDE" | "DELIVERY" = "RIDE") => prepareTransport("customer", { service, pickup, dropoff, ...(service === "DELIVERY" ? { parcel } : {}) });
function paused(error: unknown) { assert.ok(error instanceof ValidationError); assert.match(error.message, /paused/); assert.ok(!error.message.includes("PRIVATE")); return true; }

test("GLOBAL pauses ride and parcel before paid routing even in test mode", async () => {
  pause("GLOBAL"); await assert.rejects(quote(), paused); await assert.rejects(quote("DELIVERY"), paused); assert.equal(routing, 0); assert.equal(saved.length, 0);
});
test("ride and parcel controls are independent of one another and merchant controls", async () => {
  pause("RIDE"); pause("MERCHANT_DELIVERY"); pause("MERCHANT_COLLECTION");
  await assert.rejects(quote(), paused); await confirmTransport(await quote("DELIVERY")); assert.equal(saved.length, 1);
});
test("parcel pause does not stop ride quotes and confirmation", async () => {
  pause("PARCEL"); await assert.rejects(quote("DELIVERY"), paused); await confirmTransport(await quote()); assert.equal(saved.length, 1);
});
test("pause after quote is rechecked inside booking transaction before insert", async () => {
  const reviewed = await quote(); beforeTransaction = () => pause("RIDE");
  await assert.rejects(confirmTransport(reviewed), paused); assert.equal(saved.length, 0); assert.ok(!trace.includes("insert-booking"));
  assert.ok(trace.indexOf("advisory") < trace.indexOf("lock-intake:GLOBAL")); assert.ok(trace.indexOf("lock-intake:GLOBAL") < trace.indexOf("lock-intake:RIDE"));
});
test("pause after advisory-owned lookup still wins before a new booking is inserted", async () => {
  const reviewed = await quote(); afterPriorRead = () => pause("GLOBAL");
  await assert.rejects(confirmTransport(reviewed), paused); assert.equal(saved.length, 0);
});
test("owned existing ride and parcel recover while paused without new control reads or bookings", async () => {
  for (const service of ["RIDE", "DELIVERY"] as const) {
    controls.forEach(row => { row.accepting = true; }); const reviewed = await quote(service), first = await confirmTransport(reviewed); pause("GLOBAL"); trace = [];
    assert.equal((await confirmTransport(reviewed)).id, first.id); assert.deepEqual(trace, []);
  }
  assert.equal(saved.length, 2);
});
test("concurrent same-id winner is returned after advisory before a pause can deny recovery", async () => {
  const reviewed = await quote(); afterAdvisory = () => { saved.push({ id: `trip_${reviewed.id}`, userId: "customer", type: "RIDE", status: "PENDING" }); pause("GLOBAL"); };
  assert.equal((await confirmTransport(reviewed)).id, `trip_${reviewed.id}`); assert.equal(saved.length, 1); assert.ok(!trace.includes("lock-intake:GLOBAL")); assert.ok(!trace.includes("insert-booking"));
});
test("paused recovery does not accept another owner, forged signature or expired quote", async () => {
  const reviewed = await quote(); await confirmTransport(reviewed); pause("GLOBAL");
  await assert.rejects(confirmTransport({ ...reviewed, userId: "other-customer" }), /Order closed/);
  const token = signTransport(reviewed); assert.throws(() => verifyTransport(token, "other-customer"), /another account/); assert.throws(() => verifyTransport(`${token}x`, "customer"), /Invalid quote/);
  assert.throws(() => verifyTransport(signTransport({ ...reviewed, expiresAt: Date.now() - 1 } as TransportQuote), "customer"), /Quote expired/); assert.equal(saved.length, 1);
});
test("an existing deterministic reference must match the reviewed transport service", async () => {
  const reviewed = await quote();
  saved.push({ id: `trip_${reviewed.id}`, userId: "customer", type: "ORDER", status: "PENDING" });
  await assert.rejects(confirmTransport(reviewed), /Order closed/);
  saved = [];
  afterAdvisory = () => { saved.push({ id: `trip_${reviewed.id}`, userId: "customer", type: "DELIVERY", status: "PENDING" }); };
  await assert.rejects(confirmTransport(reviewed), /Order closed/);
  assert.ok(!trace.includes("insert-booking"));
});
test("missing control rows fail closed before routing with generic public copy", async () => {
  controls = controls.filter(row => row.scope !== "RIDE");
  await assert.rejects(quote(), error => error instanceof ValidationError && /temporarily unavailable/.test(error.message) && !error.message.includes("PRIVATE")); assert.equal(routing, 0);
});
test("intake database failures do not expose internal prose or start paid routing", async () => {
  intakeReadFailure = "synthetic-private-token internal-control-db.invalid:5432 ServiceIntakeControl missing";
  await assert.rejects(quote(), error => error instanceof ValidationError && /temporarily unavailable/.test(error.message) && !/synthetic-private|internal-control-db|ServiceIntakeControl/.test(error.message));
  assert.equal(routing, 0); assert.equal(saved.length, 0);
});
test("intake lock failure is sanitized before a transport booking is inserted", async () => {
  const reviewed = await quote(); intakeLockFailure = "synthetic-private-lock-token internal-control-db.invalid";
  await assert.rejects(confirmTransport(reviewed), error => error instanceof ValidationError && /temporarily unavailable/.test(error.message) && !/synthetic-private|internal-control-db/.test(error.message));
  assert.equal(saved.length, 0); assert.ok(!trace.includes("insert-booking")); assert.ok(!trace.includes("event"));
});
