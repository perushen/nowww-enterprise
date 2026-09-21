/**
 * Prove the Supabase row-level security policies against a real PostgreSQL.
 *
 * The policies in `supabase/migrations/` never run in CI, never run in the test
 * suite, and are applied by hand in a dashboard against a database this
 * repository holds no credential for. That combination is how
 * `001_profiles_rls.sql` shipped with a defect that makes every non-admin read
 * fail — nothing ever executed it.
 *
 * So this executes it. It applies the migration files themselves, in order, to
 * a disposable database, against a stub of the two things Supabase supplies:
 *
 *   - `auth.users`, because 001 declares a foreign key and a trigger on it.
 *   - `auth.uid()`, which in Supabase reads the subject out of the request JWT.
 *     PostgREST sets that claim as a GUC per request, so the stub below reads
 *     the same GUC. Switching "who is asking" is then a `set_config` call,
 *     which is exactly how Supabase behaves.
 *
 * What this does NOT claim: that the policies are applied to the live Supabase
 * project. Nothing here can see that database. It claims the files are correct
 * when applied, which is the part that was wrong.
 *
 *   ALLOW_MOCK_DATA=true DATABASE_URL=postgresql://... npx tsx scripts/verify-rls.mts
 */

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { assertFixtureDatabase } from "./fixture-target";

if (process.env.ALLOW_MOCK_DATA !== "true") {
  console.error("Refusing to run: set ALLOW_MOCK_DATA=true. This script creates fabricated accounts.");
  process.exit(1);
}
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run with NODE_ENV=production.");
  process.exit(1);
}
assertFixtureDatabase();

const url = new URL("../supabase/migrations/", import.meta.url);
const migration = (name: string) => readFileSync(new URL(name, url), "utf8");

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`);
  }
}

const ALICE = "11111111-1111-1111-1111-111111111111";
const BONGANI = "22222222-2222-2222-2222-222222222222";
const OPERATOR = "33333333-3333-3333-3333-333333333333";

/** Supabase evaluates policies as the `authenticated` role with a JWT claim. */
async function asUser(client: Client, id: string, fn: () => Promise<void>) {
  await client.query("set local role authenticated");
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
  try {
    await fn();
  } finally {
    // A policy error aborts the transaction, so this can itself fail. The
    // caller rolls back either way; losing the reset must not lose the result.
    try {
      await client.query("reset role");
    } catch {
      /* aborted transaction: the rollback that follows clears the role */
    }
  }
}

async function main() {
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();

  const schema = `rlscheck_${randomUUID().slice(0, 8)}`;
  console.log(`\nApplying the real migration files to a disposable schema (${schema}).\n`);

  try {
    // Supabase's own furniture, stubbed to the shape 001 depends on.
    await admin.query(`create schema if not exists auth`);
    await admin.query(`
      create table if not exists auth.users (
        id uuid primary key,
        email text,
        phone text,
        raw_user_meta_data jsonb
      )`);
    // PostgREST sets this GUC per request; auth.uid() reads it. Same contract.
    await admin.query(`
      create or replace function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$`);
    await admin.query(`do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      end $$`);

    /**
     * Supabase's default privileges, which are the whole reason 003 exists.
     *
     * A Supabase project ships with
     *
     *     alter default privileges in schema public
     *       grant all on functions to anon, authenticated, service_role;
     *
     * so every `create or replace function` hands `anon` its OWN grant on top of
     * the one it inherits from PUBLIC. 002 revokes from PUBLIC, which on a plain
     * PostgreSQL is sufficient and provably so -- and on Supabase leaves the
     * direct grant in place, so the helpers stay callable before sign-in.
     *
     * Without this line the fixture is a plain PostgreSQL, every check below
     * passes, and the bug ships. It did: `mode=apply` against the real project
     * reported callable_by_anon for both helpers after applying 001 and 002
     * cleanly. This makes the disposable database resemble the one that matters.
     */
    await admin.query(`alter default privileges in schema public grant execute on functions to anon`);

    await admin.query(`drop table if exists public.profiles cascade`);

    // ---- 001 alone: the defect, executed rather than described -------------
    await admin.query(migration("001_profiles_rls.sql"));
    await admin.query(`insert into auth.users (id, email) values ($1,$2),($3,$4),($5,$6)
                       on conflict (id) do nothing`,
      [ALICE, "alice@example.invalid", BONGANI, "bongani@example.invalid", OPERATOR, "op@example.invalid"]);
    await admin.query(`update public.profiles set role = 'ADMIN' where id = $1`, [OPERATOR]);

    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();

    let recursed = false;
    await client.query("begin");
    await asUser(client, ALICE, async () => {
      try {
        await client.query("select id from public.profiles");
      } catch (err) {
        recursed = /infinite recursion/i.test((err as Error).message);
      }
    });
    await client.query("rollback");
    check(
      "001 as committed makes an ordinary profile read fail with infinite recursion",
      recursed,
      "If this now passes, 001 was changed and this script is asserting the wrong thing.",
    );

    // ---- 002 on top: the fix ----------------------------------------------
    await admin.query(migration("002_profiles_rls_recursion_fix.sql"));
    await admin.query(migration("003_revoke_anon_execute.sql"));

    await client.query("begin");
    await asUser(client, ALICE, async () => {
      const own = await client.query("select id from public.profiles");
      check("a signed-in person can read their own profile", own.rowCount === 1);
      check("and sees exactly themselves, not the table", own.rows[0]?.id === ALICE);
    });
    await client.query("rollback");

    await client.query("begin");
    await asUser(client, BONGANI, async () => {
      const others = await client.query("select id from public.profiles where id = $1", [ALICE]);
      check("a signed-in person cannot read someone else's profile", others.rowCount === 0);
    });
    await client.query("rollback");

    await client.query("begin");
    await asUser(client, OPERATOR, async () => {
      const all = await client.query("select id from public.profiles");
      check("an operator can read every profile", (all.rowCount ?? 0) >= 3, `saw ${all.rowCount}`);
    });
    await client.query("rollback");

    // The control that matters most: the guard against self-elevation.
    await client.query("begin");
    await asUser(client, ALICE, async () => {
      let refused = false;
      try {
        await client.query(`update public.profiles set role = 'ADMIN' where id = $1`, [ALICE]);
        const after = await client.query(`select role from public.profiles where id = $1`, [ALICE]);
        refused = after.rows[0]?.role !== "ADMIN";
      } catch {
        refused = true;
      }
      check("a signed-in person cannot promote themselves to ADMIN", refused);
    });
    await client.query("rollback");

    await client.query("begin");
    await asUser(client, ALICE, async () => {
      const updated = await client.query(
        `update public.profiles set full_name = 'Alice Updated' where id = $1 returning full_name`,
        [ALICE],
      );
      check("but can still edit their own name", updated.rows[0]?.full_name === "Alice Updated");
    });
    await client.query("rollback");

    await client.query("begin");
    await asUser(client, BONGANI, async () => {
      const updated = await client.query(
        `update public.profiles set full_name = 'hijacked' where id = $1 returning id`,
        [ALICE],
      );
      check("and cannot edit anybody else's", updated.rowCount === 0);
    });
    await client.query("rollback");

    // A SECURITY DEFINER helper is a privilege escalation if it is reachable
    // before sign-in, so 002 revokes it from anon.
    await client.query("begin");
    await client.query("set local role anon");
    let anonBlocked = false;
    try {
      await client.query("select public.is_admin()");
    } catch (err) {
      anonBlocked = /permission denied/i.test((err as Error).message);
    }
    await client.query("rollback");
    check("the admin helper is not callable before sign-in", anonBlocked);

    await client.end();

    // ---- the single paste, on a database that never saw 001 ---------------
    // What someone applying this by hand in the dashboard actually does. The
    // two-file sequence above is the one this repository commits; the combined
    // file is what a person on a phone is asked to run, so it is executed here
    // rather than assumed to be equivalent.
    await admin.query(`drop table if exists public.profiles cascade`);
    await admin.query(`drop function if exists public.is_admin()`);
    await admin.query(`drop function if exists public.my_role()`);
    await admin.query(`drop function if exists public.handle_new_user() cascade`);

    const onePaste = readFileSync(new URL("../supabase/APPLY_IN_DASHBOARD.sql", import.meta.url), "utf8");
    let pasteFailed = "";
    try {
      await admin.query(onePaste);
    } catch (err) {
      pasteFailed = (err as Error).message;
    }
    check("the dashboard file applies to a database that never saw 001", !pasteFailed, pasteFailed);

    // Running it twice is the other thing a person will do.
    let secondRun = "";
    try {
      await admin.query(onePaste);
    } catch (err) {
      secondRun = (err as Error).message;
    }
    check("and applying it a second time changes nothing and raises nothing", !secondRun, secondRun);

    const after = new Client({ connectionString: process.env.DATABASE_URL });
    await after.connect();
    await after.query(`insert into auth.users (id, email) values ($1,$2) on conflict (id) do nothing`,
      [ALICE, "alice@example.invalid"]);

    let readsOwnRow = false;
    await after.query("begin");
    await asUser(after, ALICE, async () => {
      try {
        await after.query("select id from public.profiles where id = $1", [ALICE]);
        readsOwnRow = true;
      } catch {
        readsOwnRow = false;
      }
    });
    await after.query("rollback");
    // The whole point: after the single paste, an ordinary sign-in can read its
    // own profile rather than hitting infinite recursion.
    check("and a non-admin can then read their own profile", readsOwnRow);

    const helpers = await after.query(
      `select p.proname,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authed
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('is_admin','my_role')
        order by p.proname`,
    );
    check("both helpers exist after the single paste", helpers.rows.length === 2,
      `found ${helpers.rows.map((r) => r.proname).join(", ") || "none"}`);
    check("and neither is callable before sign-in",
      helpers.rows.every((r) => r.anon === false),
      helpers.rows.map((r) => `${r.proname} anon=${r.anon}`).join(", "));
    check("while a signed-in caller can call both",
      helpers.rows.every((r) => r.authed === true),
      helpers.rows.map((r) => `${r.proname} authenticated=${r.authed}`).join(", "));

    // ---- the very query the live workflow trusts --------------------------
    // .github/workflows/supabase-policies.yml applies the same file to the real
    // Supabase project and then fails on any row this emits. That assertion is
    // only worth having if it has been executed, so it is executed here.
    const checks = readFileSync(new URL("../supabase/checks/policies-are-correct.sql", import.meta.url), "utf8");
    const clean = await after.query<{ problem: string }>(checks);
    const rows = clean.rows.map((r) => r.problem);
    check("the shared verification query ran at all", rows.includes("ok_marker"),
      `emitted ${rows.length} row(s): ${rows.join(", ") || "none"}`);
    const problems = rows.filter((r) => r !== "ok_marker");
    check("and reports no problem against correctly applied policies", problems.length === 0, problems.join(", "));

    // And it must actually detect the defect, or it is decoration. 001's
    // policies are put back deliberately and the query is asked again.
    await after.query(migration("001_profiles_rls.sql"));
    const regressed = await after.query<{ problem: string }>(checks);
    const detected = regressed.rows.map((r) => r.problem).filter((r) => r !== "ok_marker");
    check("the query detects the recursion when 001's policies are restored",
      detected.some((p) => p.startsWith("recursive_policy:")),
      `reported: ${detected.join(", ") || "nothing"}`);

    await after.end();
  } finally {
    await admin.query(`drop table if exists public.profiles cascade`);
    await admin.query(`drop function if exists public.is_admin()`);
    await admin.query(`drop function if exists public.my_role()`);
    await admin.query(`drop function if exists public.handle_new_user() cascade`);
    await admin.query(`alter default privileges in schema public revoke execute on functions from anon`).catch(() => {});
    await admin.query(`drop schema if exists auth cascade`);
    await admin.end();
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("Failed:\n  " + failures.join("\n  "));
    process.exit(1);
  }
  console.log("The migration files were applied and the policies behaved. Fixtures were removed.\n");
}

await main();
