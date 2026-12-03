import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import type { CommerceQuote } from "../lib/agent-commerce";
import type { ServiceIntakeScope } from "../lib/service-intake-policy";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "false", NOWWW_DRIVER_DOCUMENT_EXPIRY_REQUIRED: "false", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_intake_controlled_no_provider_calls", NEXT_PUBLIC_MAPBOX_TOKEN: "pk.intake_controlled_no_provider_calls", NOAH_QUOTE_SECRET: "controlled-intake-test-only-quote-secret" });
type Booking = { id: string; userId: string; status: string; vendorId: string };
let controls: Array<{ scope: ServiceIntakeScope; accepting: boolean; revision: number; reason: string }>;
let saved: Booking[];
let trace: string[];
let beforeTransaction: (() => void) | undefined;
let onIntakeLock: (() => void) | undefined;
let beforeIntakeRead: (() => void) | undefined;
let intakeReadFailure: string | undefined;
let intakeLockFailure: string | undefined;
let routing = 0;
const pickup = { address: "Controlled merchant pickup", lat: 1, lng: 1 }, destination = { address: "Controlled destination", lat: 1.01, lng: 1.01 };
const merchant = { id: "merchant", userId: "merchant-owner", businessName: "Controlled Market", approvalStatus: "APPROVED", proposalOnly: false, services: ["GROCERY"], acceptingOrders: true, operatingRevision: 0, operatingPolicy: null, user: { address: pickup } };
const product = { id: "sku", vendorId: "merchant", name: "Controlled SKU", price: 20, category: "grocery", available: true, servedHot: false, priceConfirmed: true, stockRemaining: null, variantLabel: null, vendor: merchant };
const db = {
  serviceIntakeControl: { findMany: async ({ where, select }: { where: { scope: { in: ServiceIntakeScope[] } }; select: object }) => { assert.deepEqual(select, { scope: true, accepting: true, revision: true }); trace.push(`read:${where.scope.in.join(",")}`); beforeIntakeRead?.(); if (intakeReadFailure) throw new Error(intakeReadFailure); return controls.filter(row => where.scope.in.includes(row.scope)); } },
  product: { findMany: async () => [product] }, vendor: { findUnique: async () => merchant },
  driver: { findMany: async () => [{ id: "general", currentLat: pickup.lat, currentLng: pickup.lng, locationUpdatedAt: new Date(), locationAccuracy: 5, user: { documents: [] } }] },
  booking: {
    findUnique: async ({ where }: { where: { id: string } }) => saved.find(row => row.id === where.id) ?? null,
    count: async () => saved.filter(row => !["CANCELLED", "COMPLETED"].includes(row.status)).length,
    upsert: async ({ where, create }: { where: { id: string }; create: Booking }) => { trace.push("insert-booking"); const existing = saved.find(row => row.id === where.id); if (existing) return existing; const row = { ...create, status: "PENDING" }; saved.push(row); return row; },
  },
  orderLine: { createMany: async () => ({ count: 1 }) }, bookingEvent: { upsert: async () => ({}) },
  $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
    const query = sql.join("");
    if (query.includes('"ServiceIntakeControl"')) { trace.push(`lock-intake:${values[0]}`); if (intakeLockFailure) throw new Error(intakeLockFailure); onIntakeLock?.(); return controls.filter(row => row.scope === values[0]); }
    if (query.includes("FOR SHARE OF u")) { trace.push("lock-owner"); return [{ id: "merchant-owner" }]; }
    if (query.includes('FROM "Vendor"') && query.includes("FOR UPDATE")) { trace.push("lock-merchant"); return [{ id: "merchant" }]; }
    throw new Error("Unexpected controlled SQL");
  },
  $transaction: async <T,>(work: (tx: unknown) => Promise<T>) => { beforeTransaction?.(); return work(db); },
};
Object.assign(globalThis, { prisma: db });
const { prepareQuote, confirmQuote, signQuote, verifyQuote, CommerceError } = await import("../lib/agent-commerce");
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => { assert.equal(new URL(String(input)).hostname, "api.mapbox.com"); routing++; return Response.json({ routes: [{ distance: 2000, duration: 300, geometry: { type: "LineString", coordinates: [[1, 1], [1.01, 1.01]] } }] }); };
test.after(() => { globalThis.fetch = originalFetch; });
beforeEach(() => { controls = (["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] as const).map(scope => ({ scope, accepting: true, revision: 0, reason: "PRIVATE OPERATOR REASON" })); saved = []; trace = []; routing = 0; beforeTransaction = undefined; onIntakeLock = undefined; beforeIntakeRead = undefined; intakeReadFailure = undefined; intakeLockFailure = undefined; });
function pause(scope: ServiceIntakeScope) { controls.find(row => row.scope === scope)!.accepting = false; }
const quote = (delivery = false) => prepareQuote("customer", [{ productId: "sku", quantity: 1 }], delivery ? destination : undefined);
function paused(error: unknown) { assert.ok(error instanceof CommerceError); assert.match(error.message, /paused/); assert.ok(!error.message.includes("PRIVATE")); return true; }

test("GLOBAL stops both collection and delivery quotes before any paid routing, including test mode", async () => {
  pause("GLOBAL"); await assert.rejects(quote(), paused); await assert.rejects(quote(true), paused); assert.equal(routing, 0); assert.equal(saved.length, 0);
});
test("a merchant collection pause leaves merchant delivery confirmation and its reviewed fee intact", async () => {
  const delivery = await quote(true), collection = await quote(); assert.ok(delivery.deliveryCents! > 0);
  pause("MERCHANT_COLLECTION");
  const confirmed = await confirmQuote(delivery); assert.equal(confirmed.id, `noah_${delivery.id}`); assert.equal((confirmed as unknown as { totalCents: number }).totalCents, delivery.totalCents);
  await assert.rejects(confirmQuote(collection), paused); assert.equal(saved.length, 1);
});
test("a merchant delivery pause leaves collection independent and rejects delivery before routing", async () => {
  const collection = await quote(), delivery = await quote(true); pause("MERCHANT_DELIVERY"); routing = 0;
  await confirmQuote(collection); await assert.rejects(confirmQuote(delivery), paused); await assert.rejects(quote(true), paused); assert.equal(routing, 0); assert.equal(saved.length, 1);
});
test("RIDE and PARCEL pauses do not stop merchant collection or delivery", async () => {
  pause("RIDE"); pause("PARCEL"); await confirmQuote(await quote()); await confirmQuote(await quote(true)); assert.equal(saved.length, 2);
});
test("quote-to-transaction pause is checked under GLOBAL then service locks before business locks and insert", async () => {
  const reviewed = await quote(); beforeTransaction = () => pause("GLOBAL");
  await assert.rejects(confirmQuote(reviewed), paused); assert.equal(saved.length, 0);
  assert.ok(trace.indexOf("lock-intake:GLOBAL") < trace.indexOf("lock-intake:MERCHANT_COLLECTION"));
  assert.ok(trace.indexOf("lock-intake:MERCHANT_COLLECTION") < trace.indexOf("lock-owner")); assert.ok(!trace.includes("insert-booking"));
});
test("pause which wins the shared-row race blocks a new quote's commitment", async () => {
  const reviewed = await quote(); onIntakeLock = () => pause("MERCHANT_COLLECTION");
  await assert.rejects(confirmQuote(reviewed), paused); assert.equal(saved.length, 0);
});
test("an exact owned existing order is recoverable during a GLOBAL pause without a new intake read", async () => {
  const reviewed = await quote(); const first = await confirmQuote(reviewed); pause("GLOBAL"); trace = [];
  assert.equal((await confirmQuote(reviewed)).id, first.id); assert.equal(saved.length, 1); assert.deepEqual(trace, []);
});
test("a concurrent owned winner can recover after shared-lock wait even when intake is paused", async () => {
  const reviewed = await quote(); beforeTransaction = () => { saved.push({ id: `noah_${reviewed.id}`, userId: "customer", vendorId: "merchant", status: "PENDING" }); pause("GLOBAL"); };
  assert.equal((await confirmQuote(reviewed)).id, `noah_${reviewed.id}`); assert.equal(saved.length, 1); assert.ok(!trace.includes("insert-booking"));
});
test("intake recovery cannot widen ownership or accept forged and expired quote tokens", async () => {
  const reviewed = await quote(); await confirmQuote(reviewed); pause("GLOBAL");
  await assert.rejects(confirmQuote({ ...reviewed, userId: "other-customer" }), /Order unavailable/);
  const token = signQuote(reviewed); assert.throws(() => verifyQuote(token, "other-customer"), /another account/);
  assert.throws(() => verifyQuote(`${token}x`, "customer"), /Invalid quote/);
  assert.throws(() => verifyQuote(signQuote({ ...reviewed, expiresAt: Date.now() - 1 } as CommerceQuote), "customer"), /Quote expired/); assert.equal(saved.length, 1);
});
test("missing control records fail closed without an operator-reason disclosure", async () => {
  controls = controls.filter(row => row.scope !== "GLOBAL");
  await assert.rejects(quote(true), error => error instanceof CommerceError && /temporarily unavailable/.test(error.message) && !error.message.includes("PRIVATE")); assert.equal(routing, 0);
});
test("a preflight pause recovers the concurrent owned winner instead of rejecting its existing obligation", async () => {
  const reviewed = await quote();
  beforeIntakeRead = () => { beforeIntakeRead = undefined; saved.push({ id: `noah_${reviewed.id}`, userId: "customer", vendorId: "merchant", status: "PENDING" }); pause("GLOBAL"); };
  trace = [];
  assert.equal((await confirmQuote(reviewed)).id, `noah_${reviewed.id}`);
  assert.equal(saved.length, 1); assert.ok(!trace.includes("insert-booking")); assert.ok(!trace.includes("lock-owner"));
});
test("intake database failure is customer-safe and prevents routing or a new commerce request", async () => {
  intakeReadFailure = "synthetic-private-token at internal-control-db.invalid:5432 ServiceIntakeControl missing";
  await assert.rejects(quote(true), error => error instanceof CommerceError && /temporarily unavailable/.test(error.message) && !/synthetic-private|internal-control-db|ServiceIntakeControl/.test(error.message));
  assert.equal(routing, 0); assert.equal(saved.length, 0);
});
test("intake lock failure is sanitized before a commerce insertion or reservation", async () => {
  const reviewed = await quote(); intakeLockFailure = "synthetic-private-lock-token internal-control-db.invalid";
  await assert.rejects(confirmQuote(reviewed), error => error instanceof CommerceError && /temporarily unavailable/.test(error.message) && !/synthetic-private|internal-control-db/.test(error.message));
  assert.equal(saved.length, 0); assert.ok(!trace.includes("insert-booking")); assert.ok(!trace.includes("lock-owner"));
});
