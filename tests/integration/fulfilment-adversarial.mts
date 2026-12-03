import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[key];
const tag = randomUUID();
const appName = `qa-fulfilment-${tag}`;
const connection = new URL(target); connection.searchParams.set("application_name", appName);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: connection.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
globals.prisma = db;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("Adversarial fulfilment forbids provider I/O"); };
const route = await import("../../app/api/bookings/[id]/substitutions/route");
const userIds = [`qa-adversarial-owner-${tag}`, `qa-adversarial-merchant-${tag}`];
const [owner, merchant] = userIds;
const bookingId = `qa-adversarial-booking-${tag}`;
let vendorId: string, originalId: string, replacementId: string, lineId: string;
const context = { params: Promise.resolve({ id: bookingId }) };
function request(actor: string, body: unknown) {
  return new Request("http://127.0.0.1/api/synthetic-adversarial-substitution", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": actor }, body: JSON.stringify(body) });
}
before(async () => {
  await db.user.createMany({ data: userIds.map((id, index) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic adversarial actor", role: index ? "VENDOR" as const : "USER" as const })) });
  vendorId = (await db.vendor.create({ data: { userId: merchant, businessName: "Synthetic adversarial store", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  originalId = (await db.product.create({ data: { vendorId, name: "Synthetic original SKU", price: 20, category: "grocery", stockRemaining: 9, available: true } })).id;
  replacementId = (await db.product.create({ data: { vendorId, name: "Synthetic replacement SKU", price: 20, category: "grocery", stockRemaining: 10, available: true } })).id;
  await db.booking.create({ data: { id: bookingId, userId: owner, vendorId, type: "GROCERY", total: 20, totalCents: 2000, paymentStatus: "PAID", paymentProvider: "synthetic-test-only", merchantStatus: "PREPARING" } });
  lineId = (await db.orderLine.create({ data: { bookingId, vendorId, productId: originalId, nameSnapshot: "Synthetic original SKU", unitCents: 2000, quantity: 1, lineTotalCents: 2000 } })).id;
  await db.inventoryReservation.create({ data: { id: `${bookingId}:original`, bookingId, productId: originalId, quantity: 1, state: "COMMITTED", expiresAt: new Date(Date.now() + 60000) } });
  for (const userId of userIds) await db.pushDevice.create({ data: { userId, platform: "WEB", token: `https://push.example.invalid/${userId}` } });
});
after(async () => {
  globalThis.fetch = originalFetch; globals.prisma = db;
  try {
    await db.conversation.deleteMany({ where: { bookingId } });
    await db.supportCase.deleteMany({ where: { raisedById: { in: userIds } } });
    await db.booking.deleteMany({ where: { id: bookingId, userId: owner } });
    await db.product.deleteMany({ where: { vendorId } });
    await db.vendor.deleteMany({ where: { id: vendorId, userId: merchant } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    assert.equal(await db.booking.count({ where: { id: bookingId } }), 0);
  } finally { globals.prisma = previous; await db.$disconnect(); }
});

test("actual PostgreSQL SKU lock wait cannot authorize a substitution after its review deadline", async () => {
  const proposed = await route.POST(request(merchant, { action: "propose", orderLineId: lineId, replacementProductId: replacementId, reason: "Synthetic original item cannot be supplied today." }), context);
  assert.equal(proposed.status, 200);
  const offer = (await proposed.json()).offer;
  // A short fixture deadline makes the natural lock wait cross the boundary;
  // no clock, SQL delegate or approval result is mocked.
  const expiresAt = new Date(Date.now() + 1000);
  await db.substitutionOffer.update({ where: { id: offer.id }, data: { expiresAt } });
  const locker = new pg.Client({ connectionString: target.toString() });
  await locker.connect();
  let decision: Promise<Response> | undefined;
  try {
    await locker.query("BEGIN");
    await locker.query('SELECT "id" FROM "Product" WHERE "id"=$1 FOR UPDATE', [replacementId]);
    const lockerPid = (await locker.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    decision = route.POST(request(owner, { action: "approve", offerId: offer.id, confirmed: true }), context);
    const start = Date.now();
    let observedLock = false;
    while (Date.now() - start < 700) {
      // This observer itself holds a transaction: refresh PostgreSQL's cached
      // activity snapshot before looking for a newly blocked pool connection.
      await locker.query("SELECT pg_stat_clear_snapshot()");
      const wait = await locker.query<{ blocked: boolean }>("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND wait_event_type='Lock' AND query ILIKE '%UPDATE%Product%') AS blocked", [lockerPid]);
      if (wait.rows[0].blocked) { observedLock = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(observedLock, true, "The actual approval must be blocked on its real SKU write before expiry");
    await new Promise(resolve => setTimeout(resolve, Math.max(0, expiresAt.getTime() - Date.now() + 50)));
    await locker.query("COMMIT");
    const result = await decision;
    assert.equal(result.status, 409, "Approval must fail when its serialized write crosses the offer deadline");
    const persisted = await db.substitutionOffer.findUniqueOrThrow({ where: { id: offer.id } });
    assert.notEqual(persisted.state, "APPROVED");
    assert.equal(await db.bookingEvent.count({ where: { bookingId, event: "SUBSTITUTION_ACCEPTED" } }), 0);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: originalId } })).stockRemaining, 9);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementId } })).stockRemaining, 10);
    assert.equal(await db.inventoryReservation.count({ where: { bookingId, productId: replacementId } }), 0);
  } finally {
    await locker.query("ROLLBACK");
    if (decision) await decision.catch(() => undefined);
    await locker.end();
  }
});

test("confirmed omitted goods after an approved replacement restore the replacement SKU once without restocking the original again", async () => {
  // Explicit synthetic verification state tests stock composition only; no
  // provider is contacted and no actual refund is claimed.
  await db.booking.update({ where: { id: bookingId }, data: { total: 60, totalCents: 6000 } });
  await db.orderLine.update({ where: { id: lineId }, data: { quantity: 3, lineTotalCents: 6000 } });
  await db.product.update({ where: { id: originalId }, data: { stockRemaining: 7 } });
  await db.product.update({ where: { id: replacementId }, data: { stockRemaining: 10 } });
  await db.inventoryReservation.update({ where: { id: `${bookingId}:original` }, data: { quantity: 3, state: "COMMITTED" } });
  const proposed = await route.POST(request(merchant, { action: "propose", orderLineId: lineId, replacementProductId: replacementId, reason: "Synthetic original cannot be supplied; review replacement." }), context);
  assert.equal(proposed.status, 200);
  const offer = (await proposed.json()).offer;
  assert.equal((await route.POST(request(owner, { action: "approve", offerId: offer.id, confirmed: true }), context)).status, 200);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: originalId } })).stockRemaining, 10);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementId } })).stockRemaining, 7);
  const adjustment = await db.partialAdjustment.create({ data: { bookingId, vendorId, orderLineId: lineId, quantity: 1, unitCents: 2000, amountCents: 2000, currency: "zar", reason: "Synthetic provider-verified omitted unit for isolated stock test", status: "CONFIRMED", approvedAt: new Date(), approvedById: owner, expiresAt: new Date(Date.now() + 60000) } });
  const { applyConfirmedOmissionStock } = await import("../../lib/inventory");
  assert.equal(await db.$transaction(tx => applyConfirmedOmissionStock(adjustment.id, tx)), 1);
  assert.equal(await db.$transaction(tx => applyConfirmedOmissionStock(adjustment.id, tx)), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: originalId } })).stockRemaining, 10, "Already restored original stock cannot be restored twice");
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: replacementId } })).stockRemaining, 8, "Only the omitted replacement unit returns");
  assert.equal((await db.inventoryReservation.findFirstOrThrow({ where: { bookingId, productId: replacementId, state: "COMMITTED" } })).quantity, 2);
  assert.equal((await db.orderLine.findUniqueOrThrow({ where: { id: lineId } })).productId, originalId, "Financial SKU snapshot is unchanged");
});
