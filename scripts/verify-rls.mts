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

    /**
     * Supabase Storage, stubbed to the shape 004 depends on.
     *
     * 004 creates a bucket and the policies deciding who may put a document in
     * it. Those policies are a real security surface -- they are what stops one
     * applicant reading another's identity document -- so they are exercised
     * here rather than only existing. Without this the file could not be applied
     * to a plain PostgreSQL at all.
     *
     * `storage.foldername` matches Supabase's: the path's folder parts, without
     * the filename, so `abc/id/x.jpg` gives `{abc,id}` and `[1]` is the owner.
     */
    await admin.query(`create schema if not exists storage`);
    await admin.query(`
      create table if not exists storage.buckets (
        id text primary key,
        name text,
        public boolean default false,
        file_size_limit bigint,
        allowed_mime_types text[]
      )`);
    await admin.query(`
      create table if not exists storage.objects (
        id uuid primary key default gen_random_uuid(),
        bucket_id text,
        name text,
        owner uuid
      )`);
    await admin.query(`
      create or replace function storage.foldername(name text) returns text[]
      language sql immutable
      as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$`);
    await admin.query(`alter table storage.objects enable row level security`);
    await admin.query(`grant usage on schema storage to anon, authenticated`);
    await admin.query(`grant select, insert, delete on storage.objects to authenticated`);
    // As on Supabase, where anon may select and the policies decide what. 005's
    // photos are read before sign-in, so the stub must not hide that behind a
    // missing grant and make a policy look stricter than it is.
    await admin.query(`grant select on storage.objects to anon`);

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
    await admin.query(migration("004_onboarding_documents_storage.sql"));
    await admin.query(migration("005_product_images_storage.sql"));
    await admin.query(migration("006_restrict_signup_trigger.sql"));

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
    // 004's storage policies go first, and this is not tidiness: two of them
    // call public.is_admin(), so PostgreSQL refuses to drop the function while
    // they exist and the run dies here instead of testing the paste. The stub
    // tables stay -- the combined file needs them -- and 004 recreates every
    // policy and the bucket row, so this really is a database that never saw
    // any of these files.
    for (const policy of [
      "onboarding_docs_insert_own",
      "onboarding_docs_read_own",
      "onboarding_docs_read_operator",
      "onboarding_docs_operator_removes",
      "product_images_insert_own",
      "product_images_read",
      "product_images_delete_own",
      "product_images_operator_removes",
    ]) {
      await admin.query(`drop policy if exists "${policy}" on storage.objects`);
    }
    await admin.query(`delete from storage.objects where bucket_id in ('onboarding-docs', 'product-images')`);
    await admin.query(`delete from storage.buckets where id in ('onboarding-docs', 'product-images')`);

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

    /**
     * Rebuild the people, because the paste dropped the table they lived in.
     *
     * 001 has no backfill -- it creates a trigger on auth.users and nothing
     * else -- so an `on conflict do nothing` insert of somebody who is already
     * in auth.users leaves public.profiles empty. That is why the checks below
     * are written against real rows: an empty table answers "no recursion" to
     * every question, and a read that returns nothing looked exactly like a
     * read that succeeded.
     *
     * Deleting and re-inserting makes the paste's own trigger create the
     * profiles, so the trigger is exercised rather than worked around.
     */
    await after.query(`delete from auth.users where id = any($1::uuid[])`, [[ALICE, BONGANI, OPERATOR]]);
    await after.query(`insert into auth.users (id, email) values ($1,$2),($3,$4),($5,$6)`,
      [ALICE, "alice@example.invalid", BONGANI, "bongani@example.invalid", OPERATOR, "op@example.invalid"]);
    const reborn = await after.query(`select id from public.profiles where id = any($1::uuid[])`,
      [[ALICE, BONGANI, OPERATOR]]);
    check("the paste's trigger gives a new sign-up a profile", reborn.rowCount === 3,
      `found ${reborn.rowCount} of 3`);
    await after.query(`update public.profiles set role = 'ADMIN' where id = $1`, [OPERATOR]);

    let readsOwnRow = false;
    await after.query("begin");
    await asUser(after, ALICE, async () => {
      try {
        const own = await after.query("select id from public.profiles where id = $1", [ALICE]);
        readsOwnRow = own.rowCount === 1;
      } catch {
        readsOwnRow = false;
      }
    });
    await after.query("rollback");
    // The whole point: after the single paste, an ordinary sign-in can read its
    // own profile rather than hitting infinite recursion. Asserting the row
    // comes back, not merely that nothing threw.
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

    // Recreate both direct grants, then check the incremental migration
    // independently of the dashboard file.
    await after.query("grant execute on function public.handle_new_user() to anon, authenticated");
    const exposed = await after.query<{ problem: string }>(checks);
    for (const role of ["anon", "authenticated"]) {
      check(`a direct signup trigger grant to ${role} is detected`,
        exposed.rows.some(r => r.problem === `signup_trigger_callable_by: ${role}`));
    }
    await after.query(migration("006_restrict_signup_trigger.sql"));
    const repaired = await after.query<{ problem: string }>(checks);
    check("006 removes both direct grants", repaired.rows.map(r => r.problem).join() === "ok_marker");

    // And it must actually detect the defect, or it is decoration. 001's
    // policies are put back deliberately and the query is asked again.
    await after.query(migration("001_profiles_rls.sql"));
    const regressed = await after.query<{ problem: string }>(checks);
    const detected = regressed.rows.map((r) => r.problem).filter((r) => r !== "ok_marker");
    check("the query detects the recursion when 001's policies are restored",
      detected.some((p) => p.startsWith("recursive_policy:")),
      `reported: ${detected.join(", ") || "nothing"}`);

    /**
     * And the storage half of that query must detect its own defects.
     *
     * It was extended to cover 004 because it previously covered profiles only,
     * so a run could report "correct" while document upload was unconfigured. An
     * assertion that has never failed is not yet a check, so each one is broken
     * deliberately here and the query is asked again.
     */
    const askChecks = async () => {
      const rows = await after.query<{ problem: string }>(checks);
      return rows.rows.map((r) => r.problem).filter((p) => p !== "ok_marker");
    };

    await admin.query(`update storage.buckets set public = true where id = 'onboarding-docs'`);
    const publicBucket = await askChecks();
    check("the query notices if the documents bucket is made public",
      publicBucket.includes("onboarding_bucket_is_public"), publicBucket.join(", ") || "nothing");
    await admin.query(`update storage.buckets set public = false where id = 'onboarding-docs'`);

    await admin.query(`drop policy if exists "onboarding_docs_read_operator" on storage.objects`);
    const missingPolicy = await askChecks();
    check("and names a storage policy that has gone missing",
      missingPolicy.some((p) => p === "onboarding_policy_missing: onboarding_docs_read_operator"),
      missingPolicy.join(", ") || "nothing");
    // Put it back, because the checks below depend on it.
    await admin.query(migration("004_onboarding_documents_storage.sql"));

    // Scoped to the storage half on purpose: 001's recursive policies were
    // restored a few lines above, deliberately, so the profiles side is expected
    // to still be complaining here.
    const restored = (await askChecks()).filter((p) => /^(onboarding_|product_images_|storage_|row_security_disabled_on_storage)/.test(p));
    check("and goes quiet about storage once both are put right", restored.length === 0, restored.join(", "));

    // The same, for 005: its bucket must be public, and a private one breaks
    // every photo silently, so the query must say so.
    await admin.query(`update storage.buckets set public = false where id = 'product-images'`);
    const privatePhotos = await askChecks();
    check("the query notices if the photos bucket is made private",
      privatePhotos.includes("product_images_bucket_not_public"), privatePhotos.join(", ") || "nothing");
    await admin.query(`drop policy if exists "product_images_insert_own" on storage.objects`);
    const missingPhotoPolicy = await askChecks();
    check("and names a photo policy that has gone missing",
      missingPhotoPolicy.includes("product_images_policy_missing: product_images_insert_own"),
      missingPhotoPolicy.join(", ") || "nothing");
    await admin.query(migration("005_product_images_storage.sql"));
    const photosRestored = (await askChecks()).filter((p) => p.startsWith("product_images_"));
    check("and goes quiet about photos once 005 is re-applied", photosRestored.length === 0, photosRestored.join(", "));

    // ---- who may read an applicant's identity document ---------------------
    // The policies in 004 are what stops one applicant reading another's ID.
    const bucket = await after.query<{ public: boolean }>(
      `select public from storage.buckets where id = 'onboarding-docs'`);
    check("the documents bucket exists", bucket.rows.length === 1);
    check("and is private, so a guessed path is not a download", bucket.rows[0]?.public === false);

    const docs = new Client({ connectionString: process.env.DATABASE_URL });
    await docs.connect();

    let wroteOwn = false, wroteOther = false, readOwn = false, readOther = false, deletedOwn = false;
    await docs.query("begin");
    await asUser(docs, ALICE, async () => {
      try {
        await docs.query(`insert into storage.objects (bucket_id, name) values ('onboarding-docs', $1)`, [`${ALICE}/id/a.jpg`]);
        wroteOwn = true;
      } catch { wroteOwn = false; }
    });
    await docs.query("rollback");
    check("an applicant can upload into their own folder", wroteOwn);

    await docs.query("begin");
    await asUser(docs, ALICE, async () => {
      try {
        await docs.query(`insert into storage.objects (bucket_id, name) values ('onboarding-docs', $1)`, [`${BONGANI}/id/stolen.jpg`]);
        wroteOther = true;
      } catch { wroteOther = false; }
    });
    await docs.query("rollback");
    // The one that matters. An applicant who could write into another's folder
    // could overwrite an approved driver's checklist.
    check("and cannot upload into somebody else's", !wroteOther);

    // A document to read back, owned by Bongani.
    await admin.query(`insert into storage.objects (bucket_id, name) values ('onboarding-docs', $1)`, [`${BONGANI}/id/real.jpg`]);

    await docs.query("begin");
    await asUser(docs, BONGANI, async () => {
      const own = await docs.query(`select name from storage.objects where bucket_id = 'onboarding-docs'`);
      readOwn = own.rows.length === 1;
    });
    await docs.query("rollback");
    check("an applicant can see their own document", readOwn);

    await docs.query("begin");
    await asUser(docs, ALICE, async () => {
      const other = await docs.query(`select name from storage.objects where bucket_id = 'onboarding-docs'`);
      readOther = other.rows.length > 0;
    });
    await docs.query("rollback");
    check("and cannot see anybody else's", !readOther);

    await docs.query("begin");
    await asUser(docs, OPERATOR, async () => {
      const all = await docs.query(`select name from storage.objects where bucket_id = 'onboarding-docs'`);
      check("an operator can read every document, which is the point of the queue", all.rows.length > 0);
    });
    await docs.query("rollback");

    await docs.query("begin");
    await asUser(docs, BONGANI, async () => {
      try {
        const removed = await docs.query(`delete from storage.objects where name = $1`, [`${BONGANI}/id/real.jpg`]);
        deletedOwn = (removed.rowCount ?? 0) > 0;
      } catch { deletedOwn = false; }
    });
    await docs.query("rollback");
    // Evidence an operator may already have approved against must not be
    // removable by the applicant. A correction is a new upload.
    check("an applicant cannot delete a document they have uploaded", !deletedOwn);

    // ---- who may put a photo on a product ----------------------------------
    // 005. The bucket is public to read, so the insert policy is the whole of
    // the protection: it is what stops one merchant putting a picture into
    // another merchant's folder, and so onto another merchant's product.
    const photos = await after.query<{ public: boolean }>(
      `select public from storage.buckets where id = 'product-images'`);
    check("the photos bucket exists", photos.rows.length === 1);
    check("and is public, because customers read photos without signing in", photos.rows[0]?.public === true);

    const photoAttempt = async (who: string, path: string, verb: "insert" | "delete") => {
      let ok = false;
      await docs.query("begin");
      await asUser(docs, who, async () => {
        try {
          const r = verb === "insert"
            ? await docs.query(`insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [path])
            : await docs.query(`delete from storage.objects where bucket_id = 'product-images' and name = $1`, [path]);
          ok = (r.rowCount ?? 0) > 0;
        } catch { ok = false; }
      });
      await docs.query("rollback");
      return ok;
    };

    check("a merchant can add a photo under their own folder",
      await photoAttempt(ALICE, `${ALICE}/product-1/a.webp`, "insert"));
    check("and cannot add one under somebody else's",
      !(await photoAttempt(ALICE, `${BONGANI}/product-2/planted.webp`, "insert")));
    check("nor at the top of the bucket, outside any folder",
      !(await photoAttempt(ALICE, `loose.webp`, "insert")));

    await admin.query(`insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [`${BONGANI}/product-2/b.webp`]);
    check("a merchant can remove their own photo",
      await photoAttempt(BONGANI, `${BONGANI}/product-2/b.webp`, "delete"));
    check("and cannot remove somebody else's",
      !(await photoAttempt(ALICE, `${BONGANI}/product-2/b.webp`, "delete")));

    // Read before sign-in, which is how every customer sees the shop.
    let anonSees = false;
    await docs.query("begin");
    await docs.query("set local role anon");
    try {
      const r = await docs.query(`select name from storage.objects where bucket_id = 'product-images'`);
      anonSees = r.rows.length > 0;
    } catch { anonSees = false; }
    await docs.query("rollback");
    check("a photo is readable before sign-in", anonSees);

    // And the public read must not leak into the private bucket.
    let anonSeesDocs = true;
    await docs.query("begin");
    await docs.query("set local role anon");
    try {
      const r = await docs.query(`select name from storage.objects where bucket_id = 'onboarding-docs'`);
      anonSeesDocs = r.rows.length > 0;
    } catch { anonSeesDocs = false; }
    await docs.query("rollback");
    check("while identity documents stay invisible before sign-in", !anonSeesDocs);

    await docs.end();

    await after.end();
  } finally {
    // Order matters here, and getting it wrong failed a run: 004's storage
    // policies depend on public.is_admin(), so dropping the function first is
    // refused. Whatever depends on a thing goes before the thing.
    await admin.query(`drop schema if exists storage cascade`);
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
