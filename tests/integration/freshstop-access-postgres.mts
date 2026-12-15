import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "pg";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
assert.match(url.pathname, /^\/(nowww_ci|nowww_freshstop_[0-9]+)$/);

test("pilot tables deny API roles and remain private after accidental client grants", async () => {
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query("BEGIN");
    const tables = ['public."PilotStock"', 'public."PilotReview"'];
    const roles = ["anon", "authenticated", "service_role"];
    for (const table of tables) {
      const { rows } = await client.query("SELECT relrowsecurity FROM pg_class WHERE oid = $1::regclass", [table]);
      assert.equal(rows[0].relrowsecurity, true, table);
    }

    // Simulate Supabase defaults and replay the hardening step in isolation.
    for (const role of roles) {
      if (!(await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount)
        await client.query(`CREATE ROLE ${role}`);
      await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await client.query(`GRANT ALL ON ${tables.join(", ")} TO ${role}`);
    }
    await client.query(`GRANT ALL ON ${tables.join(", ")} TO PUBLIC`);
    await client.query(readFileSync(new URL("../../prisma/migrations/20261216_freshstop_access/migration.sql", import.meta.url), "utf8"));
    for (const role of roles) {
      for (const table of tables) {
        const { rows } = await client.query(
          "SELECT has_table_privilege($1, $2, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS allowed",
          [role, table]);
        assert.equal(rows[0].allowed, false, role + " " + table);
      }
    }

    await client.query(`INSERT INTO "PilotStock" ("productId", units) VALUES ('access-test', 2)`);
    await client.query(`INSERT INTO "PilotReview" (id, "userId", snapshot, "expiresAt")
                        VALUES ('access-test', 'buyer', '{}', now())`);
    for (const role of ["anon", "authenticated"]) {
      await client.query(`GRANT SELECT, UPDATE, DELETE, INSERT ON ${tables.join(", ")} TO ${role}`);
      await client.query(`SET LOCAL ROLE ${role}`);
      for (const table of tables) {
        assert.equal((await client.query(`SELECT 1 FROM ${table}`)).rowCount, 0);
        assert.equal((await client.query(`DELETE FROM ${table}`)).rowCount, 0);
      }
      assert.equal((await client.query('UPDATE "PilotStock" SET units = 0')).rowCount, 0);
      assert.equal((await client.query('UPDATE "PilotReview" SET "bookingId" = NULL')).rowCount, 0);
      await client.query("SAVEPOINT denied");
      await assert.rejects(client.query(`INSERT INTO "PilotStock" ("productId", units) VALUES ('other', 1)`),
        { code: "42501" });
      await client.query("ROLLBACK TO denied");
      await client.query("RESET ROLE");
    }
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
