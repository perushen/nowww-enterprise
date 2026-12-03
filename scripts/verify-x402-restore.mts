import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../tests/helpers/database-target";

// Explicit isolated loopback scope only. Never reset, restore over, or delete
// the supplied source database. The restore target is a newly owned UUID.
const source = assertIntegrationDatabaseTarget();
assert.equal(process.env.NODE_ENV, "test");
const sourceUrl = source.href;
const administrative = new URL(sourceUrl); administrative.pathname = "/postgres";
const restoredName = `nowww_restore_${randomUUID().replaceAll("-", "")}`;
const restoredUrl = new URL(sourceUrl); restoredUrl.pathname = `/${restoredName}`;
const folder = mkdtempSync(join(tmpdir(), "nowww-x402-restore-"));
const dump = join(folder, "snapshot.dump");
const psql = (url: string, sql: string) => execFileSync("psql", [url, "-X", "-v", "ON_ERROR_STOP=1", "-Atc", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: sourceUrl }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
const fixture = randomUUID();
const bookingId = `restore_${fixture}`;
let restoredOwned = false;
let checks = 0;
const check = (condition: unknown, label: string) => { assert.ok(condition, label); checks++; console.log(`PASS ${label}`); };

Object.assign(process.env, {
  NOWWW_X402_ENVIRONMENT: "test", NOWWW_X402_ENABLED: "true",
  NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3034",
  NOWWW_X402_PAY_TO: "0x1111111111111111111111111111111111111111",
  NOWWW_X402_RATE_ATOMIC_NUMERATOR: "100", NOWWW_X402_RATE_ZAR_MINOR_DENOMINATOR: "1",
  NOWWW_X402_RATE_SOURCE: "SYNTHETIC RESTORE FIXTURE; NOT MARKET FX",
  NOWWW_X402_RATE_OBSERVED_AT: new Date(Date.now() - 1000).toISOString(),
  NOWWW_X402_RATE_EXPIRES_AT: new Date(Date.now() + 600_000).toISOString(),
});
delete process.env.VERCEL_ENV;
globals.prisma = database;
try {
  check(psql(administrative.href, `SELECT count(*) FROM pg_database WHERE datname='${restoredName}'`) === "0", "restore target absent before creation");
  await database.user.create({ data: { id: fixture, name: "Synthetic restore fixture", phone: `restore-${fixture}`, email: `${fixture}@example.invalid` } });
  await database.booking.create({ data: { id: bookingId, userId: fixture, type: "RIDE", total: 100, totalCents: 10000, currency: "zar", paymentStatus: "UNPAID", dispatchReady: false, aiAgentLog: { testMode: true, source: "synthetic-restore-fixture" } } });
  const { prepareX402Payment } = await import("../lib/x402-payments");
  const review = await prepareX402Payment(bookingId, fixture);
  const original = await database.x402Attempt.findUniqueOrThrow({ where: { bookingId } });
  check(review.attempt?.status === "PREPARED" && original.proofDigest === null && original.receipt === null, "real preparation persists an unsigned, unpaid test attempt");

  execFileSync("pg_dump", [sourceUrl, "--format=custom", "--no-owner", `--file=${dump}`], { stdio: ["ignore", "pipe", "pipe"] });
  execFileSync("createdb", [`--maintenance-db=${administrative.href}`, restoredName], { stdio: ["ignore", "pipe", "pipe"] });
  restoredOwned = true;
  execFileSync("pg_restore", [`--dbname=${restoredUrl.href}`, "--no-owner", "--exit-on-error", dump], { stdio: ["ignore", "pipe", "pipe"] });

  const restored = new PrismaClient({ adapter: new PrismaPg({ connectionString: restoredUrl.href }) });
  try {
    const attempt = await restored.x402Attempt.findUniqueOrThrow({ where: { bookingId } });
    const booking = await restored.booking.findUniqueOrThrow({ where: { id: bookingId } });
    check(attempt.nonce === original.nonce && attempt.termsDigest === original.termsDigest && JSON.stringify(attempt.terms) === JSON.stringify(original.terms), "restore retains the exact nonce, conversion and immutable signing review");
    check(booking.userId === fixture && booking.paymentProvider === "x402" && booking.paymentStatus === "PENDING" && attempt.status === "PREPARED", "restore retains ownership and does not fabricate payment");
    check(await restored.bookingEvent.count({ where: { bookingId, event: "PAYMENT_INITIATED" } }) === 1, "restore retains one durable initiation event");
    check(await restored.ledgerEntry.count({ where: { bookingId } }) === 0, "unsigned restore fixture has no charge or payable");
    check(psql(restoredUrl.href, `SELECT relrowsecurity FROM pg_class WHERE oid='"X402Attempt"'::regclass`) === "t", "private attempt RLS survives restoration");
    check(psql(restoredUrl.href, `SELECT count(*) FROM pg_constraint WHERE conrelid='"X402Attempt"'::regclass AND contype IN ('c','f')`) === "9", "foreign key and all eight consistency checks survive restoration");
    check(psql(restoredUrl.href, `SELECT count(*) FROM pg_indexes WHERE tablename='X402Attempt' AND indexdef LIKE 'CREATE UNIQUE INDEX%'`) === "5", "attempt, booking, nonce, proof and transaction uniqueness survive restoration");
    check(psql(restoredUrl.href, `SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`) === "41", "all 41 applied migrations survive restoration");
  } finally { await restored.$disconnect(); }
} finally {
  try {
    await database.bookingEvent.deleteMany({ where: { bookingId } });
    await database.x402Attempt.deleteMany({ where: { bookingId, userId: fixture } });
    await database.booking.deleteMany({ where: { id: bookingId, userId: fixture } });
    await database.user.deleteMany({ where: { id: fixture } });
    if (restoredOwned) execFileSync("dropdb", [`--maintenance-db=${administrative.href}`, restoredName], { stdio: ["ignore", "pipe", "pipe"] });
  } finally {
    globals.prisma = previous;
    await database.$disconnect();
    rmSync(folder, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ passed: checks, failed: 0, boundary: "Owned loopback PostgreSQL dump/restore with an explicitly synthetic unsigned payment; no facilitator or wallet called." }));
