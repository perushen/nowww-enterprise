import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

assertIntegrationDatabaseTarget();
// Independent real-PostgreSQL and actual EIP-712 verification. Only the
// external facilitator's HTTP responses are controlled; no real funds move.
Object.assign(process.env, {
  NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_X402_ENVIRONMENT: "test", NOWWW_X402_ENABLED: "true",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000", NOWWW_X402_PAY_TO: `0x${"1".repeat(40)}`,
  NOWWW_X402_RATE_ATOMIC_NUMERATOR: "1000", NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR: "1",
  NOWWW_X402_RATE_SOURCE: "Independent synthetic test conversion; not a market rate",
  NOWWW_X402_RATE_OBSERVED_AT: new Date(Date.now() - 1000).toISOString(),
  NOWWW_X402_RATE_EXPIRES_AT: new Date(Date.now() + 30 * 60_000).toISOString(),
});
for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "VERCEL_ENV"]) delete process.env[key];
const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = { prisma: globals.prisma, fetch: globalThis.fetch };
globals.prisma = database;
const wallet = privateKeyToAccount(generatePrivateKey());
type ProviderBehavior = "success" | "verify_reject" | "verify_timeout" | "settle_timeout" | "settle_wrong_amount" | "settle_pending_200" | "settle_pending_503";
let behavior: ProviderBehavior = "success";
let pendingTransaction = "";
const calls: string[] = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, "https://x402.org", "No outbound provider other than the pinned facilitator is permitted");
  assert.equal(init?.method, "POST");
  const body = JSON.parse(String(init?.body));
  calls.push(url.pathname);
  if (url.pathname === "/facilitator/verify") {
    if (behavior === "verify_timeout") throw new Error("Controlled lost verify response");
    return Response.json({ isValid: behavior !== "verify_reject", payer: wallet.address });
  }
  assert.equal(url.pathname, "/facilitator/settle");
  if (behavior === "settle_timeout") throw new Error("Controlled lost settle response after possible broadcast");
  if (behavior === "settle_pending_200" || behavior === "settle_pending_503") {
    pendingTransaction = `0x${randomBytes(32).toString("hex")}`;
    return Response.json({ success: false, errorReason: "settlement_pending", transaction: pendingTransaction, network: "eip155:84532", payer: wallet.address }, { status: behavior === "settle_pending_503" ? 503 : 200 });
  }
  return Response.json({ success: true, transaction: `0x${randomBytes(32).toString("hex")}`, network: "eip155:84532", payer: wallet.address,
    amount: behavior === "settle_wrong_amount" ? "1" : body.paymentRequirements.amount });
};
const route = await import("../../app/api/checkout/x402/route");
const payments = await import("../../lib/payments");
const { getX402Payment } = await import("../../lib/x402-payments");
const cancelRoute = await import("../../app/api/bookings/[id]/cancel/route");
const { paidInTestMode } = await import("../../lib/payouts");
const actors: string[] = [], bookings: string[] = [];
type Fixture = { id: string; owner: string };
async function fixture(provider: string | null = null, testMode = true): Promise<Fixture> {
  const owner = randomUUID(), id = randomUUID(); actors.push(owner); bookings.push(id);
  await database.user.create({ data: { id: owner, name: "Independent payment fixture", email: `${owner}@example.invalid`, phone: `ci-${owner}` } });
  await database.booking.create({ data: { id, userId: owner, type: "RIDE", total: 100, totalCents: 10000, currency: "zar", paymentStatus: provider ? "PENDING" : "UNPAID", paymentProvider: provider, dispatchReady: false, aiAgentLog: { source: "transport", testMode } } });
  behavior = "success"; calls.length = 0;
  return { id, owner };
}
const request = (row: Fixture, proof?: string, extra: object = {}) => new Request("http://localhost:3000/api/checkout/x402", {
  method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": row.owner, ...(proof ? { "PAYMENT-SIGNATURE": proof } : {}) },
  body: JSON.stringify({ bookingId: row.id, ...extra }),
});
const read = (row: Fixture) => route.GET(new Request(`http://localhost:3000/api/checkout/x402?bookingId=${encodeURIComponent(row.id)}`, { headers: { "x-nowww-user-id": row.owner } }));
async function prepare(row: Fixture) {
  const response = await route.POST(request(row));
  assert.equal(response.status, 402, JSON.stringify(await response.clone().json()));
  assert.match(response.headers.get("cache-control") || "", /no-store/);
  const required = response.headers.get("payment-required"); assert.ok(required);
  const body = await response.json(); assert.equal(body.attempt.status, "PREPARED");
  assert.deepEqual(JSON.parse(Buffer.from(required, "base64").toString()), body.attempt.required);
  return body.attempt;
}
async function proof(attempt: Awaited<ReturnType<typeof prepare>>, mutation: Record<string, unknown> = {}) {
  const authorization = { from: wallet.address, to: attempt.payTo, value: attempt.atomicAmount, validAfter: "0", validBefore: String(Math.floor(Date.parse(attempt.expiresAt) / 1000)), nonce: attempt.nonce, ...mutation };
  const signature = await wallet.signTypedData({
    domain: { name: "USDC", version: "2", chainId: 84532, verifyingContract: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" },
    types: { TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
    primaryType: "TransferWithAuthorization",
    message: { from: authorization.from as `0x${string}`, to: authorization.to as `0x${string}`, value: BigInt(authorization.value), validAfter: BigInt(authorization.validAfter), validBefore: BigInt(authorization.validBefore), nonce: authorization.nonce as `0x${string}` },
  });
  return Buffer.from(JSON.stringify({ x402Version: 2, resource: attempt.required.resource, accepted: attempt.requirements, payload: { signature, authorization } })).toString("base64");
}
async function assertUnpaid(row: Fixture) {
  assert.notEqual((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).paymentStatus, "PAID");
  assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), 0);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: row.id, event: "PAYMENT_CONFIRMED" } }), 0);
}
after(async () => {
  try {
    await database.paymentEvent.deleteMany({ where: { bookingId: { in: bookings } } });
    await database.x402Attempt.deleteMany({ where: { bookingId: { in: bookings } } });
    await database.booking.deleteMany({ where: { id: { in: bookings }, userId: { in: actors } } });
    for (const actor of actors) await database.rateLimitCounter.deleteMany({ where: { key: { contains: actor } } });
    await database.user.deleteMany({ where: { id: { in: actors } } });
  } finally { globals.prisma = previous.prisma; globalThis.fetch = previous.fetch; await database.$disconnect(); }
});

test("independent: unauthenticated/cross-owner reads and browser payment claims cannot expose or settle", async () => {
  const row = await fixture(), other = await fixture();
  const anonymous = await route.GET(new Request(`http://localhost:3000/api/checkout/x402?bookingId=${row.id}`));
  assert.equal(anonymous.status, 401);
  const foreign = await read({ ...row, owner: other.owner }); assert.equal(foreign.status, 404);
  const invented = await route.POST(request(row, undefined, { paid: true, receipt: { success: true } })); assert.equal(invented.status, 400);
  assert.equal(await database.x402Attempt.count({ where: { bookingId: row.id } }), 0);
  assert.equal(calls.length, 0); await assertUnpaid(row);
});

test("independent: legacy ownership and non-test obligations reject test-token takeover", async () => {
  const legacy = await fixture("stripe");
  assert.equal((await route.POST(request(legacy))).status, 409);
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: legacy.id } })).paymentProvider, "stripe");
  const live = await fixture(null, false);
  assert.equal((await route.POST(request(live))).status, 409);
  assert.equal(await database.x402Attempt.count({ where: { bookingId: { in: [legacy.id, live.id] } } }), 0);
  assert.equal(calls.length, 0); await assertUnpaid(live);
});

test("independent: concurrent preparation returns one immutable review without transfer or settlement", async () => {
  const row = await fixture();
  const responses = await Promise.all([route.POST(request(row)), route.POST(request(row)), route.POST(request(row))]);
  assert.deepEqual(responses.map(r => r.status), [402, 402, 402]);
  const bodies = await Promise.all(responses.map(r => r.json()));
  assert.equal(new Set(bodies.map(b => b.attempt.id)).size, 1);
  assert.equal(new Set(bodies.map(b => b.attempt.nonce)).size, 1);
  assert.equal(await database.x402Attempt.count({ where: { bookingId: row.id } }), 1);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: row.id, event: "PAYMENT_INITIATED" } }), 1);
  assert.equal(calls.length, 0); await assertUnpaid(row);
});

test("independent: wrong amount, recipient and copied other-order authorization never reach facilitator", async () => {
  const row = await fixture(), review = await prepare(row);
  for (const mutation of [{ value: "1" }, { to: `0x${"2".repeat(40)}` }]) {
    assert.equal((await route.POST(request(row, await proof(review, mutation)))).status, 400);
  }
  const other = await fixture(), otherReview = await prepare(other);
  assert.notEqual(otherReview.nonce, review.nonce);
  assert.equal((await route.POST(request(other, await proof(review)))).status, 400);
  assert.equal(calls.length, 0); await assertUnpaid(row); await assertUnpaid(other);
});

test("independent: verification rejection never settles or creates paid accounting", async () => {
  const row = await fixture(), review = await prepare(row); behavior = "verify_reject";
  const response = await route.POST(request(row, await proof(review))); assert.equal(response.status, 200);
  assert.equal((await response.json()).attempt.status, "REJECTED");
  assert.deepEqual(calls, ["/facilitator/verify"]); await assertUnpaid(row);
});

test("independent: lost settlement result remains UNKNOWN across GET and repeated signed submission", async () => {
  const row = await fixture(), review = await prepare(row), signed = await proof(review); behavior = "settle_timeout";
  const first = await route.POST(request(row, signed)); assert.equal(first.status, 200);
  assert.equal((await first.json()).attempt.status, "UNKNOWN");
  behavior = "success";
  assert.equal((await (await read(row)).json()).attempt.status, "UNKNOWN");
  assert.equal((await (await route.POST(request(row, signed))).json()).attempt.status, "UNKNOWN");
  assert.deepEqual(calls, ["/facilitator/verify", "/facilitator/settle"]);
  assert.equal(await database.paymentEvent.count({ where: { bookingId: row.id, status: "NEEDS_REVIEW" } }), 1);
  await assertUnpaid(row);
});

test("independent: a malformed settlement amount cannot become a receipt or paid booking", async () => {
  const row = await fixture(), review = await prepare(row); behavior = "settle_wrong_amount";
  const response = await route.POST(request(row, await proof(review))); assert.equal(response.status, 200);
  assert.equal((await response.json()).attempt.status, "UNKNOWN");
  const attempt = await database.x402Attempt.findUniqueOrThrow({ where: { bookingId: row.id } });
  assert.equal(attempt.receipt, null); assert.equal(attempt.transaction, null); await assertUnpaid(row);
});

test("independent: concurrent valid proof settles once, balances exact original cents and excludes real payouts", async () => {
  const row = await fixture(), review = await prepare(row), signed = await proof(review);
  const responses = await Promise.all([route.POST(request(row, signed)), route.POST(request(row, signed))]);
  for (const response of responses) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const final = await read(row); assert.equal(final.status, 200); assert.equal((await final.json()).attempt.status, "PAID");
  assert.deepEqual(calls, ["/facilitator/verify", "/facilitator/settle"]);
  const booking = await database.booking.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(booking.paymentProvider, "x402"); assert.equal(booking.paymentStatus, "PAID");
  const ledger = await database.ledgerEntry.findMany({ where: { bookingId: row.id } });
  assert.equal(ledger.length, 2); assert.equal(ledger.reduce((sum, entry) => sum + entry.amountCents, 0), 0);
  assert.equal(ledger.find(entry => entry.amountCents > 0)?.amountCents, 10000);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: row.id, event: "PAYMENT_CONFIRMED" } }), 1);
  assert.equal(await database.paymentEvent.count({ where: { bookingId: row.id, provider: "x402", status: "PROCESSED" } }), 1);
  assert.equal(paidInTestMode({ paymentProvider: "x402", aiAgentLog: {} }), true, "Unknown legacy log cannot turn test-token payments into live payable funds");
  await route.POST(request(row, signed)); assert.equal(calls.length, 2);
});

test("independent: browser roles cannot read or mutate private signed-payment records", async () => {
  const row = await fixture(); await prepare(row);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL! }), client = await pool.connect();
  const role = `qa_x402_privacy_${randomUUID().replaceAll("-", "")}`;
  try {
    assert.deepEqual((await client.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') AND has_table_privilege(oid, 'public.\"X402Attempt\"', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')")).rows, [], "Any installed browser roles must have no private-table grants");
    await client.query("BEGIN");
    assert.equal((await client.query("SELECT relrowsecurity FROM pg_class WHERE relname='X402Attempt'")).rows[0]?.relrowsecurity, true);
    // Like the existing document-privacy verifier, create our own browser-like
    // role inside this rolled-back transaction. Fresh CI has no Supabase roles
    // yet; never modify shared anon/authenticated identities to run a test.
    await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`);
    await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    for (const sql of ['SELECT * FROM "X402Attempt"', 'UPDATE "X402Attempt" SET status=\'UNKNOWN\'']) {
      await client.query("SAVEPOINT private_attempt");
      await client.query(`SET LOCAL ROLE "${role}"`);
      await assert.rejects(client.query(sql), (error: unknown) => (error as { code?: string }).code === "42501");
      await client.query("ROLLBACK TO SAVEPOINT private_attempt");
      await client.query("RESET ROLE");
      await client.query("RELEASE SAVEPOINT private_attempt");
    }
    // RLS remains protective even under accidental browser CRUD grants.
    await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON "X402Attempt" TO "${role}"`);
    await client.query(`SET LOCAL ROLE "${role}"`);
    assert.deepEqual((await client.query('SELECT * FROM "X402Attempt"')).rows, []);
    assert.equal((await client.query('UPDATE "X402Attempt" SET status=\'UNKNOWN\'')).rowCount, 0);
    assert.equal((await client.query('DELETE FROM "X402Attempt"')).rowCount, 0);
    await client.query("ROLLBACK");
  } finally { await client.query("ROLLBACK").catch(() => undefined); client.release(); await pool.end(); }
});

test("independent: a corrupted immutable review cannot finalize through generic paid helper", async () => {
  const row = await fixture(), review = await prepare(row);
  await database.x402Attempt.update({ where: { bookingId: row.id }, data: { termsDigest: "corrupted-independent-fixture" } });
  assert.equal((await read(row)).status, 409);
  await assert.rejects(payments.markBookingPaid({ bookingId: row.id, mode: "demo", chargedCents: 10000 }));
  await assertUnpaid(row); assert.equal(calls.length, 0);
  assert.ok(review.id);
});

test("independent: durable receipt survives real ledger failure; production cannot finalize; isolated recovery never settles twice", async () => {
  const row = await fixture(), review = await prepare(row), signed = await proof(review);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
  const oldDeployment = process.env.VERCEL_ENV;
  try {
    assert.match(row.id, /^[0-9a-f-]{36}$/);
    // Actual database failure at the ledger boundary. This private disposable
    // target has no concurrent fixtures; the NOT VALID constraint affects only
    // attempted new ledger inserts for this exact synthetic booking.
    await pool.query(`ALTER TABLE "LedgerEntry" ADD CONSTRAINT x402_independent_rollback CHECK ("bookingId" <> '${row.id}') NOT VALID`);
    const response = await route.POST(request(row, signed)); assert.equal(response.status, 503);
    const attempt = await database.x402Attempt.findUniqueOrThrow({ where: { bookingId: row.id } });
    assert.equal(attempt.status, "SETTLED"); assert.ok(attempt.transaction); assert.ok(attempt.receipt);
    await assertUnpaid(row);
    assert.equal(await database.paymentEvent.count({ where: { bookingId: row.id, type: "test-payment.settled" } }), 0, "Failed local accounting rolls back its event too");
    assert.deepEqual(calls, ["/facilitator/verify", "/facilitator/settle"]);
    await pool.query('ALTER TABLE "LedgerEntry" DROP CONSTRAINT x402_independent_rollback');

    process.env.VERCEL_ENV = "production";
    const production = await read(row); assert.equal(production.status, 401, "Production must not accept local demo identity headers");
    // Exercise the additional business guard with the exact known owner, even
    // if a real production identity had passed the independent auth boundary.
    const body = await getX402Payment(row.id, row.owner); assert.equal(body.available, false); assert.equal(body.attempt?.status, "SETTLED");
    await assert.rejects(payments.markBookingPaid({ bookingId: row.id, mode: "x402", provider: "x402", chargedCents: 10000, x402Settlement: { attemptId: attempt.id, transaction: attempt.transaction! } }));
    await assertUnpaid(row);
    delete process.env.VERCEL_ENV;
    const recovered = await read(row); assert.equal(recovered.status, 200);
    const recoveredBody = await recovered.json(); assert.equal(recoveredBody.attempt.status, "PAID");
    assert.equal(recoveredBody.available, false, "Recovered paid status cannot offer a second payment");
    assert.deepEqual(calls, ["/facilitator/verify", "/facilitator/settle"], "Local recovery cannot resend settlement");
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), 2);
    assert.equal(await database.bookingEvent.count({ where: { bookingId: row.id, event: "PAYMENT_CONFIRMED" } }), 1);
  } finally {
    if (oldDeployment === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = oldDeployment;
    await pool.query('ALTER TABLE "LedgerEntry" DROP CONSTRAINT IF EXISTS x402_independent_rollback').finally(() => pool.end());
  }
});

test("independent: changing an order after review refuses signed proof before external verification", async () => {
  const row = await fixture(), review = await prepare(row), signed = await proof(review);
  await database.booking.update({ where: { id: row.id }, data: { totalCents: 11000, total: 110 } });
  assert.equal((await route.POST(request(row, signed))).status, 409);
  const attempt = await database.x402Attempt.findUniqueOrThrow({ where: { bookingId: row.id } });
  assert.equal(attempt.amountCents, 10000); assert.equal(attempt.status, "PREPARED");
  assert.equal(calls.length, 0); await assertUnpaid(row);
});

test("independent: cancellation and credit release cannot rewrite the saved original payment amount", async () => {
  const row = await fixture();
  await database.booking.update({ where: { id: row.id }, data: { creditAppliedCents: 1000 } });
  const review = await prepare(row); assert.equal(review.amountCents, 9000);
  await database.booking.update({ where: { id: row.id }, data: { status: "CANCELLED", creditAppliedCents: 0 } });
  const response = await read(row); assert.equal(response.status, 200);
  const body = await response.json(); assert.equal(body.available, false);
  assert.equal(body.amountCents, 9000); assert.equal(body.attempt.amountCents, 9000);
  assert.equal(body.attempt.atomicAmount, review.atomicAmount);
  assert.equal(calls.length, 0); await assertUnpaid(row);
});

test("independent: cancellation preview states test-token review without promising a bank refund or transfer", async () => {
  const row = await fixture(), review = await prepare(row);
  await route.POST(request(row, await proof(review)));
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).paymentStatus, "PAID");
  const before = calls.length;
  const response = await cancelRoute.GET(new Request(`http://localhost:3000/api/bookings/${row.id}/cancel`, { headers: { "x-nowww-user-id": row.owner } }), { params: Promise.resolve({ id: row.id }) });
  assert.equal(response.status, 200);
  const { policy } = await response.json();
  assert.equal(policy.eligible, true); assert.equal(policy.feeCents, 0);
  assert.match(policy.confirmation, /test-token refunds.*separate reviewed transfer/i);
  assert.match(policy.confirmation, /no transfer is promised or confirmed/i);
  assert.doesNotMatch(policy.confirmation, /bank.*credit|request a full refund/i);
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: row.id } })).status, "PENDING");
  assert.equal(calls.length, before, "Policy preview cannot submit a transfer or refund");
});

test("independent: pending settlement retains its transaction hash without paid accounting or another broadcast", async () => {
  for (const pending of ["settle_pending_200", "settle_pending_503"] as const) {
    const row = await fixture(), review = await prepare(row), signed = await proof(review);
    behavior = pending;
    const response = await route.POST(request(row, signed)); assert.equal(response.status, 200);
    const body = await response.json(); assert.equal(body.attempt.status, "UNKNOWN");
    assert.equal(body.attempt.transaction, pendingTransaction);
    const attempt = await database.x402Attempt.findUniqueOrThrow({ where: { bookingId: row.id } });
    assert.equal(attempt.transaction, pendingTransaction);
    assert.equal((attempt.receipt as { success?: unknown }).success, false);
    assert.equal((attempt.receipt as { errorReason?: unknown }).errorReason, "settlement_pending");
    assert.equal(await database.paymentEvent.count({ where: { bookingId: row.id, status: "NEEDS_REVIEW" } }), 1);
    behavior = "success";
    assert.equal((await (await read(row)).json()).attempt.transaction, pendingTransaction);
    assert.equal((await (await route.POST(request(row, signed))).json()).attempt.status, "UNKNOWN");
    assert.deepEqual(calls, ["/facilitator/verify", "/facilitator/settle"]);
    await assertUnpaid(row);
  }
});
