/** Local PostgreSQL restore drill. Never uses a hosted database or global roles. */
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import pg from "pg";
import { assertIntegrationDatabaseTarget } from "../tests/helpers/database-target";

assert.equal(process.env.NOWWW_RESTORE_DRILL, "1", "Explicit local backup/restore drill opt-in required");
const source = assertIntegrationDatabaseTarget();
assert.match(source.pathname, /^\/nowww_web_[0-9]{8}$/, "Restore drill requires a fresh, dated disposable candidate database");
const targetName = `nowww_web_restore_${source.pathname.slice(-8)}`;
const target = new URL(source); target.pathname = `/${targetName}`;
const admin = new URL(source); admin.pathname = "/postgres";
const sourceDb = new pg.Client({ connectionString: source.toString() });
const adminDb = new pg.Client({ connectionString: admin.toString() });
const restoreDb = new pg.Client({ connectionString: target.toString() });
const tag = randomUUID(); const userId = `qa-restore-user-${tag}`; const bookingId = `qa-restore-booking-${tag}`;
const artifacts = resolve(process.env.NOWWW_ACCEPTANCE_ARTIFACTS ?? "coverage/web-acceptance");
mkdirSync(artifacts, { recursive: true });
const dump = resolve(artifacts, `candidate-${tag}.dump`);
const results: { name: string; passed: boolean; detail?: unknown }[] = [];
let createdTarget = false; let restoreConnected = false;
function checked(name: string, detail?: unknown) { results.push({ name, passed: true, ...(detail === undefined ? {} : { detail }) }); }
try {
  await sourceDb.connect(); await adminDb.connect();
  assert.equal((await adminDb.query("SELECT count(*)::int AS count FROM pg_database WHERE datname=$1", [targetName])).rows[0].count, 0, "Refusing to replace any existing database");
  const unfinished = (await sourceDb.query('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL')).rows[0].count;
  assert.equal(unfinished, 0, "Source migration history must be complete");
  const sourceMigrations = (await sourceDb.query('SELECT migration_name,checksum FROM "_prisma_migrations" ORDER BY migration_name')).rows;
  assert.ok(sourceMigrations.length >= 36, "Candidate must contain the new commerce migrations");
  await sourceDb.query('INSERT INTO "User" (id,email,phone,name,role,"createdAt") VALUES ($1,$2,$3,$4,\'USER\',now())', [userId, `${userId}@example.invalid`, `synthetic-${tag}`, "Synthetic local restore fixture"]);
  await sourceDb.query('INSERT INTO "Booking" (id,"userId",type,status,total,"totalCents",currency,"paymentStatus","createdAt","lifecycleUpdatedAt","aiAgentLog") VALUES ($1,$2,\'RIDE\',\'PENDING\',100,10000,\'zar\',\'PAID\',now(),now(),$3::jsonb)', [bookingId, userId, JSON.stringify({source:"synthetic-restore-drill-only",testMode:true,transportCents:10000})]);
  // Accounting goes through the actual domain function; only actors and the
  // payment fact are fixtures. This never calls a payment provider.
  const { postSettlement } = await import("../lib/ledger");
  await postSettlement(bookingId);
  const sourceLedger = (await sourceDb.query('SELECT "entryType",account,"amountCents",currency,reference FROM "LedgerEntry" WHERE "bookingId"=$1 ORDER BY reference',[bookingId])).rows;
  assert.ok(sourceLedger.length >= 2); assert.equal(sourceLedger.reduce((sum,row)=>sum+row.amountCents,0),0);
  const tables = (await sourceDb.query<{tablename:string}>("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(row=>row.tablename);
  const counts: Record<string,number> = {};
  for (const table of tables) counts[table] = Number((await sourceDb.query(`SELECT count(*) AS count FROM public."${table.replaceAll('"','""')}"`)).rows[0].count);
  const hasIntake = tables.includes("ServiceIntakeControl") && tables.includes("ServiceIntakeDecision");
  const intakeControls = hasIntake ? (await sourceDb.query('SELECT scope,accepting,revision FROM "ServiceIntakeControl" ORDER BY scope')).rows : [];
  const intakeDecisions = hasIntake ? (await sourceDb.query('SELECT id,scope,"actorId",reason,revision,"previousAccepting",accepting,at FROM "ServiceIntakeDecision" ORDER BY scope,revision')).rows : [];
  execFileSync("pg_dump", ["--format=custom", "--no-owner", "--no-acl", "--dbname", source.toString(), "--file", dump], {stdio:"pipe",timeout:60_000});
  checked("Custom PostgreSQL backup created", { tables: tables.length, migrations: sourceMigrations.length, sha256:createHash("sha256").update(readFileSync(dump)).digest("hex") });
  await adminDb.query(`CREATE DATABASE "${targetName}"`); createdTarget = true;
  execFileSync("pg_restore", ["--exit-on-error", "--no-owner", "--no-acl", "--dbname", target.toString(), dump], {stdio:"pipe",timeout:60_000});
  await restoreDb.connect(); restoreConnected = true;
  assert.deepEqual((await restoreDb.query('SELECT migration_name,checksum FROM "_prisma_migrations" ORDER BY migration_name')).rows,sourceMigrations);
  for (const table of tables) assert.equal(Number((await restoreDb.query(`SELECT count(*) AS count FROM public."${table.replaceAll('"','""')}"`)).rows[0].count),counts[table],`Restored ${table} row count`);
  checked("Every public table and exact migration checksum restored", { tables:tables.length });
  if (hasIntake) {
    assert.deepEqual((await restoreDb.query('SELECT scope,accepting,revision FROM "ServiceIntakeControl" ORDER BY scope')).rows, intakeControls);
    assert.deepEqual((await restoreDb.query('SELECT id,scope,"actorId",reason,revision,"previousAccepting",accepting,at FROM "ServiceIntakeDecision" ORDER BY scope,revision')).rows, intakeDecisions);
    checked("Service intake switches and exact private decision history survive restoration", { controls:intakeControls.length, decisions:intakeDecisions.length });
    const boundaries = (await restoreDb.query("SELECT c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('ServiceIntakeControl','ServiceIntakeDecision') ORDER BY c.relname")).rows;
    assert.equal(boundaries.length,2); assert.ok(boundaries.every(row=>row.relrowsecurity === true));
    assert.equal(Number((await restoreDb.query("SELECT count(*) AS count FROM pg_policies WHERE schemaname='public' AND tablename IN ('ServiceIntakeControl','ServiceIntakeDecision')")).rows[0].count),0);
    checked("Restored intake tables retain private RLS without browser policies");
  }
  assert.deepEqual((await restoreDb.query('SELECT "entryType",account,"amountCents",currency,reference FROM "LedgerEntry" WHERE "bookingId"=$1 ORDER BY reference',[bookingId])).rows, sourceLedger);
  assert.equal((await restoreDb.query('SELECT "totalCents","paymentStatus" FROM "Booking" WHERE id=$1',[bookingId])).rows[0].totalCents,10000);
  checked("Booking and balanced immutable ledger survive restoration", { entries:sourceLedger.length });
  // Prove foreign keys still protect the recovered records.
  await assert.rejects(restoreDb.query('UPDATE "Booking" SET "userId"=$1 WHERE id=$2',[`missing-${tag}`,bookingId]),error=>(error as {code?:string}).code === "23503");
  checked("Restored foreign-key integrity rejects an orphan booking");
} catch(error) {
  results.push({ name:"Restore drill", passed:false, detail:error instanceof Error?error.message:"Failed" });
  throw error;
} finally {
  if (restoreConnected) await restoreDb.end();
  if (createdTarget) await adminDb.query(`DROP DATABASE "${targetName}"`);
  await sourceDb.query('DELETE FROM "Booking" WHERE id=$1 AND "userId"=$2',[bookingId,userId]);
  await sourceDb.query('DELETE FROM "User" WHERE id=$1 AND email=$2',[userId,`${userId}@example.invalid`]);
  assert.equal((await sourceDb.query('SELECT count(*)::int AS count FROM "User" WHERE id=$1',[userId])).rows[0].count,0);
  await sourceDb.end(); await adminDb.end();
  writeFileSync(resolve(artifacts,"backup-restore.json"),JSON.stringify({runAt:new Date().toISOString(),environment:"Disposable loopback PostgreSQL only",source:source.pathname.slice(1),target:targetName,targetRemoved:createdTarget,providerAccess:false,results},null,2)+"\n");
}
console.log(JSON.stringify({passed:results.filter(result=>result.passed).length,failed:results.filter(result=>!result.passed).length,report:resolve(artifacts,"backup-restore.json")}));
