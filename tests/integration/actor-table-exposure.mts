import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import pg from "pg";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
const destination = assertIntegrationDatabaseTarget();
const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
assert.equal(schema.includes("@@map("), false, "Update table discovery if mapped model names are introduced");
const tables = [...schema.matchAll(/^model ([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm)].map(match => match[1]);
assert.ok(tables.includes("Message") && tables.includes("Conversation") && tables.includes("PushDevice") && tables.includes("NotificationDelivery"));

test("actual disposable PostgreSQL denies all Prisma app tables to unprivileged API-like roles and any installed anon/authenticated grants", async () => {
  const client = new pg.Client({ connectionString: destination.toString() });
  await client.connect();
  const suffix = randomUUID().replaceAll("-", "");
  const roles = [`qa_anon_${suffix}`, `qa_auth_${suffix}`];
  try {
    const existing = await client.query<{ name: string; actor: string; canRead: boolean; canWrite: boolean }>(`
      SELECT c.relname AS name, r.rolname AS actor,
        has_table_privilege(r.oid,c.oid,'SELECT') AS "canRead",
        has_table_privilege(r.oid,c.oid,'INSERT,UPDATE,DELETE') AS "canWrite"
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN pg_roles r
      WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND r.rolname IN ('anon','authenticated')
    `, [tables]);
    assert.deepEqual(existing.rows.filter(row => row.canRead || row.canWrite), [], "Installed local API roles must not have direct app-table grants; hosted grants require a separate audit");
    await client.query("BEGIN");
    for (const role of roles) {
      await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    }
    const present = await client.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname='public' AND tablename=ANY($1::text[])", [tables]);
    assert.deepEqual(present.rows.map(row => row.name).sort(), [...tables].sort(), "Every committed application model must exist in the migrated database");
    for (const role of roles) for (const table of tables) {
      // SAVEPOINT recovers from PostgreSQL's expected permission error without
      // faking a role result or leaving the transaction aborted for later probes.
      await client.query("SAVEPOINT actor_probe");
      await client.query(`SET LOCAL ROLE "${role}"`);
      assert.equal((await client.query<{ actor: string }>("SELECT current_user AS actor")).rows[0].actor, role);
      await assert.rejects(client.query(`SELECT * FROM public."${table}" LIMIT 0`), error => (error as { code?: string }).code === "42501", `${table} must reject direct SELECT for ${role}`);
      await client.query("ROLLBACK TO SAVEPOINT actor_probe");
      await client.query("RESET ROLE");
      await client.query("RELEASE SAVEPOINT actor_probe");
    }
  } finally {
    await client.query("ROLLBACK");
    // All test roles/grants were transactional. No persistent roles, grants or
    // table rows are created, and no production/Supabase endpoint is contacted.
    assert.equal((await client.query<{ count: number }>("SELECT count(*)::int AS count FROM pg_roles WHERE rolname=ANY($1::text[])", [roles])).rows[0].count, 0);
    await client.end();
  }
});
