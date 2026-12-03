import assert from "node:assert/strict";
import test from "node:test";
import { createHash, X509Certificate } from "node:crypto";
import pg from "pg";
import { rootCertificates } from "node:tls";
import { matchingStagingRoot, inspectPreviewDatabaseTls } from "../scripts/inspect-preview-database-tls.mjs";
import { postgresConnectionOptions } from "../lib/staging-database-tls.mjs";
import { STAGING_DATABASE_TARGET as t } from "../lib/staging-database-target.mjs";
import { STAGING_CA_PROVENANCE, trustedStagingCaBundle } from "../lib/staging-database-ca.server.mjs";

const url = () => `postgresql://${t.role}.${t.projectRef}:synthetic-test-password-at-least-32-characters@${t.host}:${t.port}/${t.database}?sslmode=verify-full`;
const env = () => ({ DATABASE_URL: url(), VERCEL_ENV: "preview", VERCEL_PROJECT_ID: t.vercelProjectId, VERCEL_GIT_REPO_OWNER: t.repositoryOwner, VERCEL_GIT_REPO_SLUG: t.repositoryName, VERCEL_GIT_COMMIT_REF: t.branch, NOWWW_STAGING_SUPABASE_PROJECT_REF: t.projectRef });

test("pinned production trust anchors match publisher artifact hashes, CA properties and validity", () => {
  assert.deepEqual(STAGING_CA_PROVENANCE.map(x => x.sha256), ["700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7", "5865d2b26f6128e5795a13ae58b6543599bdb82d808f7f62e3c9a8d7e8527970"]);
  for (const entry of STAGING_CA_PROVENANCE) {
    assert.match(entry.source, /^https:\/\/raw\.githubusercontent\.com\/supabase\/cli\/466485003e9fc4a3c15bf80b5369fddba65c2846\//);
    assert.equal(createHash("sha256").update(entry.pem).digest("hex"), entry.sha256);
    const cert = new X509Certificate(entry.pem);
    assert.equal(cert.ca, true); assert.equal(cert.subject, cert.issuer); assert.equal(cert.verify(cert.publicKey), true);
    assert.ok(Date.parse(cert.validFrom) < Date.now() && Date.now() < Date.parse(cert.validTo));
    assert.equal(Object.isFrozen(entry), true);
  }
  assert.equal((trustedStagingCaBundle().match(/BEGIN CERTIFICATE/g) || []).length, 2);
});

test("actual installed pg parser retains explicit pinned CA and hostname verification for the staging runtime", () => {
  const original = env(); const options = postgresConnectionOptions(original);
  assert.equal(original.DATABASE_URL, url());
  assert.equal(new URL(options.connectionString).search, "");
  // The installed driver exposes parsed parameters internally; assert that
  // representation rather than merely inspecting our input configuration.
  const client = new pg.Client(options) as unknown as { connectionParameters: { host: string; port: number; ssl: { ca: string; rejectUnauthorized: boolean; servername: string } } };
  const ssl = client.connectionParameters.ssl;
  assert.equal(ssl.ca, trustedStagingCaBundle());
  assert.equal(ssl.rejectUnauthorized, true); assert.equal(ssl.servername, t.host);
  assert.equal(client.connectionParameters.host, t.host); assert.equal(client.connectionParameters.port, 5432);
});

test("staging runtime refuses wrong environment, repository, branch, project, role, host or SSL overrides", () => {
  const bad = [{ VERCEL_ENV: "production" }, { VERCEL_ENV: undefined }, { VERCEL_PROJECT_ID: "other" }, { VERCEL_GIT_REPO_OWNER: "other" }, { VERCEL_GIT_REPO_SLUG: "other" }, { VERCEL_GIT_COMMIT_REF: "main" }, { NOWWW_STAGING_SUPABASE_PROJECT_REF: "aqqpyfntmpjvonyfaimy" }, { NOWWW_STAGING_SUPABASE_PROJECT_REF: undefined }, { DATABASE_URL: url().replace(t.role, "postgres") }, { DATABASE_URL: url().replace(t.host, "db.aqqpyfntmpjvonyfaimy.supabase.co") }, { DATABASE_URL: url() + "&sslmode=disable" }, { DATABASE_URL: url() + "&sslrootcert=/attacker.pem" }, { DATABASE_URL: url() + "&sslaccept=accept_invalid_certs" }, { DATABASE_URL: url().replace("verify-full", "disable") }];
  for (const patch of bad) assert.throws(() => postgresConnectionOptions({ ...env(), ...patch }), /refused/);
  // A staging DSN remains protected even if its explicit staging flag is absent.
  assert.throws(() => postgresConnectionOptions({ DATABASE_URL: url() }), /refused/);
});

test("non-staging PostgreSQL connections preserve their original driver behavior", () => {
  for (const DATABASE_URL of ["postgresql://local:synthetic@127.0.0.1:5432/test?sslmode=disable", "postgresql://postgres:synthetic@db.aqqpyfntmpjvonyfaimy.supabase.co:5432/postgres?sslmode=require"]) {
    assert.deepEqual(postgresConnectionOptions({ DATABASE_URL }), { connectionString: DATABASE_URL });
  }
  assert.throws(() => postgresConnectionOptions({}), /DATABASE_URL is not set/);
});


test("engine trust selects the actual cryptographic root despite the roots sharing a subject", () => {
  assert.equal(new X509Certificate(STAGING_CA_PROVENANCE[0].pem).subject, new X509Certificate(STAGING_CA_PROVENANCE[1].pem).subject);
  for (const entry of STAGING_CA_PROVENANCE) assert.equal(matchingStagingRoot([new X509Certificate(entry.pem).raw]), entry.sha256);
  assert.throws(() => matchingStagingRoot([rootCertificates[0]]), /no matching pinned issuer/);
  for (const chain of [[], Array(17).fill(STAGING_CA_PROVENANCE[0].pem), ["not-a-certificate"]]) assert.throws(() => matchingStagingRoot(chain));
});

test("preflight itself refuses non-preview scope before opening a database connection", async () => {
  await assert.rejects(inspectPreviewDatabaseTls({ ...env(), VERCEL_ENV: "production" }), /refused/);
});
