import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const destination = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOAH_QUOTE_SECRET: "synthetic-disposable-support-action-key-not-deployed" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
const { prisma } = await import("../../lib/prisma");
const { prepareSupportAction, verifySupportAction } = await import("../../lib/noah/support-action");
const { invokeTool } = await import("../../lib/agent/contract");
const { AGENT_TOOLS } = await import("../../lib/agent/tools");
const { POST, GET } = await import("../../app/api/agent/support/route");
const { resetRateLimits } = await import("../../lib/rate-limit");
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("External HTTP is forbidden in support action integration tests"); };
after(async () => { globalThis.fetch = realFetch; await prisma.$disconnect(); });

async function fixture() {
  const suffix = randomUUID().replaceAll("-", "");
  const users = await Promise.all(["owner", "stranger"].map(kind => prisma.user.create({ data: { id: `${kind}-${suffix}`, email: `${kind}-${suffix}@example.invalid`, phone: `synthetic-${kind}-${suffix}`, name: `Synthetic support ${kind}` } })));
  const booking = await prisma.booking.create({ data: { userId: users[0].id, type: "RIDE", status: "COMPLETED", total: 50, totalCents: 5000, paymentStatus: "UNPAID" } });
  const identity = { userId: users[0].id, email: users[0].email, name: users[0].name, phone: users[0].phone, role: "USER" as const, mode: "demo" as const, supabaseId: null };
  const args = { category: "REFUND", subject: "Synthetic dispute for integration only", body: "This is a synthetic report. No real refund or provider action is requested.", bookingId: booking.id };
  await prisma.pushDevice.create({ data: { userId: users[0].id, platform: "ANDROID", token: `ExpoPushToken[synthetic-support-${suffix}]` } });
  return { users, booking, identity, args, suffix, cleanup: async () => {
    await prisma.notification.deleteMany({ where: { userId: { in: users.map(user => user.id) } } });
    await prisma.pushDevice.deleteMany({ where: { userId: { in: users.map(user => user.id) } } });
    await prisma.supportCase.deleteMany({ where: { raisedById: { in: users.map(user => user.id) } } });
    await prisma.bookingEvent.deleteMany({ where: { bookingId: booking.id } });
    await prisma.booking.delete({ where: { id: booking.id } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
  } };
}

test("real PostgreSQL: twelve exact confirmations create one case/message/audit and HTTP recovery remains owner-scoped", async () => {
  const f = await fixture();
  try {
    const draft = await prepareSupportAction(f.args, f.identity);
    assert.equal(await prisma.supportCase.count({ where: { raisedById: f.identity.userId } }), 0);
    const action = verifySupportAction(draft.token, f.identity);
    const results = await Promise.all(Array.from({ length: 12 }, () => invokeTool(AGENT_TOOLS, "open_support_case", action.args, { identity: f.identity, confirmed: true, operationId: action.operationId })));
    assert.ok(results.every(result => result.ok), JSON.stringify(results));
    const refs = results.map(result => result.ok ? (result.data as { reference: string }).reference : "failed");
    assert.equal(new Set(refs).size, 1);
    const cases = await prisma.supportCase.findMany({ where: { raisedById: f.identity.userId }, include: { messages: true } });
    assert.equal(cases.length, 1); assert.equal(cases[0].messages.length, 1);
    assert.equal(cases[0].id, action.operationId); assert.equal(cases[0].severity, "HIGH");
    assert.equal(await prisma.bookingEvent.count({ where: { bookingId: f.booking.id, event: "SUPPORT_OPENED" } }), 1);
    assert.equal(await prisma.notification.count({ where: { userId: f.identity.userId, type: "SUPPORT_OPENED" } }), 1);
    assert.equal(await prisma.notificationDelivery.count({ where: { notification: { userId: f.identity.userId }, status: "PENDING" } }), 1);
    resetRateLimits();
    const response = await POST(new Request("http://localhost/api/agent/support", { method: "POST", headers: { "x-nowww-user-id": f.identity.userId }, body: JSON.stringify({ operation: "confirm", token: draft.token, confirmed: true }) }));
    assert.equal(response.status, 200); assert.equal((await response.json()).receipt.reference, refs[0]);
    const own = await GET(new Request(`http://localhost/api/agent/support?operationId=${action.operationId}`, { headers: { "x-nowww-user-id": f.identity.userId } }));
    assert.equal(own.status, 200); assert.equal((await own.json()).receipt.reference, refs[0]);
    const other = await GET(new Request(`http://localhost/api/agent/support?operationId=${action.operationId}`, { headers: { "x-nowww-user-id": f.users[1].id } }));
    assert.equal(other.status, 404); assert.doesNotMatch(await other.text(), /NW-|Synthetic dispute/);
    const unchanged = await prisma.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
    assert.equal(unchanged.status, "COMPLETED"); assert.equal(unchanged.paymentStatus, "UNPAID");
  } finally { await f.cleanup(); }
});

test("real PostgreSQL: a required booking-audit failure rolls back case and message; the same action can recover", async () => {
  const f = await fixture();
  const client = new pg.Client({ connectionString: destination.toString() });
  const trigger = `noah_support_failure_${f.suffix}`;
  await client.connect();
  try {
    const draft = await prepareSupportAction(f.args, f.identity);
    const action = verifySupportAction(draft.token, f.identity);
    // Fixture-scoped trigger reaches the actual database transaction boundary.
    // UUID-only suffixes and generated fixture IDs are not user input.
    assert.match(f.identity.userId, /^owner-[a-f0-9]{32}$/);
    await client.query(`CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."actorId" = '${f.identity.userId}' THEN RAISE EXCEPTION 'synthetic audit unavailable'; END IF; RETURN NEW; END $$`);
    await client.query(`CREATE TRIGGER "${trigger}" BEFORE INSERT ON "BookingEvent" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`);
    await assert.rejects(() => invokeTool(AGENT_TOOLS, "open_support_case", action.args, { identity: f.identity, confirmed: true, operationId: action.operationId }));
    assert.equal(await prisma.supportCase.count({ where: { raisedById: f.identity.userId } }), 0);
    assert.equal(await prisma.supportMessage.count({ where: { authorId: f.identity.userId } }), 0);
    assert.equal(await prisma.bookingEvent.count({ where: { bookingId: f.booking.id } }), 0);
    assert.equal(await prisma.notification.count({ where: { userId: f.identity.userId } }), 0);
    await client.query(`DROP TRIGGER "${trigger}" ON "BookingEvent"`);
    const recovered = await invokeTool(AGENT_TOOLS, "open_support_case", action.args, { identity: f.identity, confirmed: true, operationId: action.operationId });
    assert.equal(recovered.ok, true);
    assert.equal(await prisma.supportCase.count({ where: { raisedById: f.identity.userId } }), 1);
  } finally {
    await client.query(`DROP TRIGGER IF EXISTS "${trigger}" ON "BookingEvent"`);
    await client.query(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    await client.end();
    await f.cleanup();
  }
});
