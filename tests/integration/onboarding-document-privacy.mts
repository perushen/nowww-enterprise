import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const destination = assertIntegrationDatabaseTarget();
const permissionDenied = (error: unknown) => (error as { code?: string }).code === "42501";

test("private onboarding documents deny browser grants, retain RLS defence, and remain writable by the privileged server", async () => {
  const client = new pg.Client({ connectionString: destination.toString() });
  await client.connect();
  const tag = randomUUID().replaceAll("-", "");
  const role = `qa_document_privacy_${tag}`;
  const userId = `qa-document-privacy-${tag}`;
  const documentId = `qa-document-privacy-document-${tag}`;
  const forgedId = `qa-document-privacy-forged-${tag}`;
  const storagePath = `synthetic-private-owner/${tag}/document.pdf`;
  try {
    const posture = await client.query<{ enabled: boolean; forced: boolean; policies: number; serverPrivileged: boolean }>(`
      SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
        (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid) AS policies,
        (c.relowner=r.oid OR r.rolsuper OR r.rolbypassrls) AS "serverPrivileged"
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_roles r ON r.rolname=current_user
      WHERE n.nspname='public' AND c.relname='OnboardingDocument'
    `);
    assert.equal(posture.rows.length, 1);
    assert.equal(posture.rows[0].enabled, true, "Private document RLS must be enabled by the committed migration");
    assert.equal(posture.rows[0].forced, false, "The privileged table owner must retain the existing server access path");
    assert.equal(posture.rows[0].policies, 0, "No browser policy may expose storage paths or operator review facts");
    assert.equal(posture.rows[0].serverPrivileged, true, "The server connection needs table ownership or BYPASSRLS; never use a browser role");
    const browserGrants = await client.query<{ actor: string; privileged: boolean }>(`
      SELECT rolname AS actor,
        has_table_privilege(oid, 'public."OnboardingDocument"', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS privileged
      FROM pg_roles WHERE rolname IN ('anon','authenticated')
    `);
    assert.deepEqual(browserGrants.rows.filter(row => row.privileged), [], "Installed browser roles must have every table privilege revoked");

    // Own temporary role and all synthetic rows are transaction scoped. No
    // shared anon/authenticated role or grant is changed by this acceptance.
    await client.query("BEGIN");
    await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT`);
    await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await client.query(`INSERT INTO "User" (id,email,phone,name,role,"createdAt") VALUES ($1,$2,$3,'Synthetic document privacy actor','DRIVER',now())`,
      [userId, `${userId}@example.invalid`, `synthetic-${userId}`]);
    await client.query(`INSERT INTO "OnboardingDocument"
      (id,"userId",kind,"storagePath","contentType","sizeBytes","uploadedAt","declaredExpiryDate")
      VALUES ($1,$2,'license',$3,'application/pdf',1024,now(),'2027-10-18')`, [documentId, userId, storagePath]);
    const privilegedRead = await client.query<{ storagePath: string; declared: string }>(`
      SELECT "storagePath", "declaredExpiryDate"::text AS declared FROM "OnboardingDocument" WHERE id=$1`, [documentId]);
    assert.deepEqual(privilegedRead.rows, [{ storagePath, declared: "2027-10-18" }]);

    // Without table grants the direct browser-like SQL fails, rather than
    // returning the applicant's or another person's private record.
    for (const sql of [
      'SELECT "storagePath", "verifiedExpiryDate" FROM "OnboardingDocument"',
      'UPDATE "OnboardingDocument" SET "verifiedExpiryDate"=DATE \'2099-01-01\'',
    ]) {
      await client.query("SAVEPOINT no_document_grant");
      await client.query(`SET LOCAL ROLE "${role}"`);
      await assert.rejects(client.query(sql), permissionDenied);
      await client.query("ROLLBACK TO SAVEPOINT no_document_grant");
      await client.query("RESET ROLE");
      await client.query("RELEASE SAVEPOINT no_document_grant");
    }

    // Exercise RLS itself, independently of the missing grants. CRUD grants
    // deliberately exclude TRUNCATE, which PostgreSQL does not protect by RLS.
    await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON "OnboardingDocument" TO "${role}"`);
    await client.query(`SET LOCAL ROLE "${role}"`);
    assert.equal((await client.query<{ actor: string }>("SELECT current_user AS actor")).rows[0].actor, role);
    assert.deepEqual((await client.query('SELECT id,"storagePath","declaredExpiryDate","verifiedExpiryDate","expiryDecision" FROM "OnboardingDocument"')).rows, [], "RLS must hide every record even after an accidental CRUD grant");
    assert.equal((await client.query(`UPDATE "OnboardingDocument" SET "verifiedExpiryDate"='2099-01-01',"expiryDecision"='VERIFIED',"expiryReviewedAt"=now(),"expiryReviewVersion"=99 WHERE id=$1`, [documentId])).rowCount, 0, "Browser SQL cannot self-verify an existing document");
    assert.equal((await client.query('DELETE FROM "OnboardingDocument" WHERE id=$1', [documentId])).rowCount, 0, "Browser SQL cannot erase adverse evidence");
    await client.query("RESET ROLE");
    await client.query("SAVEPOINT forbidden_document_insert");
    await client.query(`SET LOCAL ROLE "${role}"`);
    await assert.rejects(client.query(`INSERT INTO "OnboardingDocument"
      (id,"userId",kind,"storagePath","contentType","sizeBytes","uploadedAt","verifiedExpiryDate","expiryDecision","expiryReviewedAt")
      VALUES ($1,$2,'license',$3,'application/pdf',1024,now(),'2099-01-01','VERIFIED',now())`,
      [forgedId, userId, `${storagePath}-forged`]), permissionDenied, "Even a valid-looking forged operator review must fail RLS");
    await client.query("ROLLBACK TO SAVEPOINT forbidden_document_insert");
    await client.query("RESET ROLE");
    await client.query("RELEASE SAVEPOINT forbidden_document_insert");

    const unchanged = await client.query<{ storagePath: string; verified: null; decision: null; version: number }>(`
      SELECT "storagePath","verifiedExpiryDate" AS verified,"expiryDecision" AS decision,"expiryReviewVersion" AS version
      FROM "OnboardingDocument" WHERE id=$1`, [documentId]);
    assert.deepEqual(unchanged.rows, [{ storagePath, verified: null, decision: null, version: 0 }], "Browser attempts cannot change private storage or review facts");
    const serverWrite = await client.query(`UPDATE "OnboardingDocument" SET
      "verifiedExpiryDate"='2027-10-18',"expiryDecision"='VERIFIED',"expiryReviewedAt"=now(),"expiryReviewVersion"=1 WHERE id=$1`, [documentId]);
    assert.equal(serverWrite.rowCount, 1, "The privileged server retains its operator-review write path");
    assert.equal((await client.query<{ date: string }>('SELECT "verifiedExpiryDate"::text AS date FROM "OnboardingDocument" WHERE id=$1', [documentId])).rows[0].date, "2027-10-18");
  } finally {
    // ROLLBACK removes the private fixture and temporary role/grants, including
    // after an expected denial aborts a transaction. Actual shared roles stay intact.
    await client.query("ROLLBACK");
    assert.equal((await client.query<{ count: number }>("SELECT count(*)::int AS count FROM pg_roles WHERE rolname=$1", [role])).rows[0].count, 0);
    assert.equal((await client.query<{ count: number }>('SELECT count(*)::int AS count FROM "OnboardingDocument" WHERE id=ANY($1::text[])', [[documentId, forgedId]])).rows[0].count, 0);
    assert.equal((await client.query<{ count: number }>('SELECT count(*)::int AS count FROM "User" WHERE id=$1', [userId])).rows[0].count, 0);
    await client.end();
  }
});
