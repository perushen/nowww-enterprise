import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { Client } from "pg";
import { performPolicyOperation } from "../../scripts/supabase-policy-operation";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated local integration opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "Disposable local database only");
assert.equal(url.pathname, "/nowww_ci", "Integration database must be nowww_ci");
assert.equal(url.search, "", "Local fixture URI cannot override its target via query parameters");
const connection = { host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || "5432"), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: "nowww_ci" };
const admin = new Client(connection);
await admin.connect();
after(async () => { await admin.end(); });
const applySql = readFileSync(new URL("../../supabase/APPLY_IN_DASHBOARD.sql", import.meta.url), "utf8");
const checkSql = readFileSync(new URL("../../supabase/checks/policies-are-correct.sql", import.meta.url), "utf8");

async function fixture(run: (client: Client) => Promise<void>) {
  const name = `nowww_policy_${randomUUID().replaceAll("-", "")}`;
  // Identifier is generated locally and not derived from untrusted input.
  await admin.query(`CREATE DATABASE "${name}"`);
  const client = new Client({ ...connection, database: name });
  try {
    await client.connect();
    await client.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
    END $$`);
    await client.query(`CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text, raw_user_meta_data jsonb);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon;
      CREATE SCHEMA storage;
      CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
      CREATE TABLE storage.objects (id uuid PRIMARY KEY, bucket_id text, name text, owner uuid);
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA auth,storage TO anon,authenticated;
      GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
      GRANT SELECT ON storage.objects TO anon;`);
    await run(client);
  } finally { await client.end(); await admin.query(`DROP DATABASE "${name}"`); }
}

async function snapshot(client: Client) {
  return (await client.query(`SELECT jsonb_build_object(
    'profiles', to_regclass('public.profiles')::text,
    'buckets', (SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY id),'[]'::jsonb) FROM storage.buckets b),
    'policies', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',polname,'relation',polrelid::regclass::text,'qual',pg_get_expr(polqual,polrelid),'check',pg_get_expr(polwithcheck,polrelid)) ORDER BY polname),'[]'::jsonb) FROM pg_policy),
    'functions', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',proname,'acl',proacl::text) ORDER BY proname),'[]'::jsonb) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('is_admin','my_role','handle_new_user'))
    ) AS state`)).rows[0].state;
}

test("real PostgreSQL policies: status of an unconfigured platform reports problems without changes", async () => fixture(async client => {
  const before = await snapshot(client);
  const result = await performPolicyOperation(client, "status", checkSql);
  assert.equal(result.correct, false);
  assert.ok(result.problemCount > 0);
  assert.deepEqual(await snapshot(client), before);
}));
test("real PostgreSQL policies: full committed apply verifies and repeated apply is idempotent", async () => fixture(async client => {
  assert.deepEqual(await performPolicyOperation(client, "apply", checkSql, applySql), { correct: true, problemCount: 0 });
  const first = await snapshot(client);
  assert.deepEqual(await performPolicyOperation(client, "apply", checkSql, applySql), { correct: true, problemCount: 0 });
  assert.deepEqual(await snapshot(client), first);
  assert.equal((await client.query("SELECT has_function_privilege('anon','public.is_admin()','execute') AS allowed")).rows[0].allowed, false);
}));
test("real PostgreSQL policies: verified status remains a read-only snapshot", async () => fixture(async client => {
  await performPolicyOperation(client, "apply", checkSql, applySql);
  const before = await snapshot(client);
  assert.deepEqual(await performPolicyOperation(client, "status", checkSql, "DROP TABLE public.profiles CASCADE"), { correct: true, problemCount: 0 });
  assert.deepEqual(await snapshot(client), before);
  const checkTransaction = `SELECT 'ok_marker' AS problem WHERE current_setting('transaction_read_only')='on' AND current_setting('transaction_isolation')='repeatable read'`;
  assert.equal((await performPolicyOperation(client, "status", checkTransaction)).correct, true);
}));
test("real PostgreSQL policies: write attempts in a status check are refused and rolled back", async () => fixture(async client => {
  const before = await snapshot(client);
  await assert.rejects(performPolicyOperation(client, "status", "INSERT INTO storage.buckets(id) VALUES ('must-not-exist') RETURNING 'ok_marker' AS problem"), /read-only/);
  assert.deepEqual(await snapshot(client), before);
  assert.equal((await client.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "off");
}));
test("real PostgreSQL policies: privacy and function privilege drift is reported, not silently repaired", async () => fixture(async client => {
  await performPolicyOperation(client, "apply", checkSql, applySql);
  await client.query("UPDATE storage.buckets SET public=true WHERE id='onboarding-docs'; GRANT EXECUTE ON FUNCTION public.is_admin() TO anon; ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY");
  const before = await snapshot(client);
  const result = await performPolicyOperation(client, "status", checkSql);
  assert.equal(result.correct, false);
  assert.ok(result.problemCount >= 3);
  assert.deepEqual(await snapshot(client), before);
  assert.equal((await performPolicyOperation(client, "apply", checkSql, applySql)).correct, true);
}));
test("real PostgreSQL policies: verification failure rolls back all real policy, grant and bucket changes", async () => fixture(async client => {
  const before = await snapshot(client);
  const failingChecks = "SELECT 'ok_marker' AS problem UNION ALL SELECT 'synthetic-verification-failure'";
  await assert.rejects(performPolicyOperation(client, "apply", failingChecks, applySql), /entire apply was rolled back/);
  assert.deepEqual(await snapshot(client), before);
  assert.equal((await client.query("SELECT to_regclass('public.profiles') AS relation")).rows[0].relation, null);
}));
test("real PostgreSQL policies: SQL failure after the real apply restores the complete prior state", async () => fixture(async client => {
  const before = await snapshot(client);
  await assert.rejects(performPolicyOperation(client, "apply", checkSql, `${applySql}\nSELECT * FROM public.synthetic_policy_failure_missing;`), /does not exist/);
  assert.deepEqual(await snapshot(client), before);
  assert.equal((await performPolicyOperation(client, "apply", checkSql, applySql)).correct, true);
}));
