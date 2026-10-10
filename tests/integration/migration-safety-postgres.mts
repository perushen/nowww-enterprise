import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import { Client } from "pg";
import { inspectMigrationHistory } from "../../scripts/migration-inspect";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST,"1","Dedicated local integration opt-in required");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(url.hostname),"Disposable local database only");
assert.equal(url.pathname,"/nowww_ci","Integration database must be nowww_ci");
const admin = new Client({connectionString:url.toString()});
await admin.connect();
after(async () => { await admin.end(); });
const committed = new Map([["001_first","aaa"],["002_second","bbb"]]);

async function fixture(run: (client: Client) => Promise<void>) {
  const name = `nowww_guard_${randomUUID().replaceAll("-","")}`;
  // Identifier generated from UUID, never input or external data.
  await admin.query(`CREATE DATABASE "${name}"`);
  const target = new URL(url); target.pathname = `/${name}`;
  const client = new Client({connectionString:target.toString()});
  try { await client.connect(); await run(client); }
  finally { await client.end(); await admin.query(`DROP DATABASE "${name}"`); }
}
const historySql = `CREATE TABLE public._prisma_migrations (id text PRIMARY KEY, migration_name text NOT NULL, checksum text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, rolled_back_at timestamptz)`;

test("real PostgreSQL: a fresh schema is inspected without creating history", async () => fixture(async client => {
  assert.deepEqual(await inspectMigrationHistory(client,committed),{fresh:true,applied:0,pending:["001_first","002_second"]});
  assert.equal((await client.query("SELECT to_regclass('public._prisma_migrations') AS relation")).rows[0].relation,null);
}));
test("real PostgreSQL: an unbaselined populated schema fails closed", async () => fixture(async client => {
  await client.query('CREATE TABLE public."SyntheticExisting" (id int)');
  await assert.rejects(inspectMigrationHistory(client,committed),/baseline/);
  assert.equal((await client.query("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")).rows[0].count,"1");
}));
test("real PostgreSQL: finished prefix and pending migrations remain read-only", async () => fixture(async client => {
  await client.query(historySql);
  await client.query("INSERT INTO public._prisma_migrations VALUES ('synthetic','001_first','aaa',now(),now(),NULL)");
  assert.deepEqual(await inspectMigrationHistory(client,committed),{fresh:false,applied:1,pending:["002_second"]});
  assert.equal((await client.query("SELECT count(*) FROM public._prisma_migrations")).rows[0].count,"1");
}));
test("real PostgreSQL: unfinished migration is refused and transaction is released", async () => fixture(async client => {
  await client.query(historySql);
  await client.query("INSERT INTO public._prisma_migrations VALUES ('synthetic','001_first','aaa',now(),NULL,NULL)");
  await assert.rejects(inspectMigrationHistory(client,committed),/unfinished/);
  await client.query("CREATE TABLE public.synthetic_after_rollback (id int)");
}));
test("real PostgreSQL: checksum mismatch and foreign history are refused", async () => fixture(async client => {
  await client.query(historySql);
  await client.query("INSERT INTO public._prisma_migrations VALUES ('synthetic','001_first','changed',now(),now(),NULL)");
  await assert.rejects(inspectMigrationHistory(client,committed),/differs/);
  await client.query("UPDATE public._prisma_migrations SET migration_name='unknown'");
  await assert.rejects(inspectMigrationHistory(client,committed),/unknown/);
}));
test("real PostgreSQL: explicitly rolled-back failed attempt remains pending", async () => fixture(async client => {
  await client.query(historySql);
  await client.query("INSERT INTO public._prisma_migrations VALUES ('synthetic','001_first','aaa',now(),NULL,now())");
  assert.equal((await inspectMigrationHistory(client,committed)).applied,0);
}));
test("real PostgreSQL: actual replayed repository SQL matches all recorded checksums", async () => {
  const actual = new Map<string,string>();
  for (const name of readdirSync("prisma/migrations").sort()) {
    if (name === "migration_lock.toml") continue;
    actual.set(name,createHash("sha256").update(readFileSync(`prisma/migrations/${name}/migration.sql`)).digest("hex"));
  }
  const state = await inspectMigrationHistory(admin,actual);
  assert.equal(state.fresh,false); assert.equal(state.applied,actual.size); assert.deepEqual(state.pending,[]);
});
