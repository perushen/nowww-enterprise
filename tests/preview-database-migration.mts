import assert from "node:assert/strict";
import test from "node:test";
import { preparePreviewDatabase, previewDatabaseMigrationPlan, STAGING_DATABASE_TARGET as target } from "../scripts/prepare-preview-database.mjs";

const password = "synthetic-unit-password-never-a-credential";
const url = () => `postgresql://${target.role}.${target.projectRef}:${password}@${target.host}:${target.port}/${target.database}?sslmode=verify-full`;
const fixture = () => ({ NOWWW_PREVIEW_MIGRATE: "true", VERCEL_ENV: "preview", VERCEL_PROJECT_ID: target.vercelProjectId, VERCEL_GIT_REPO_OWNER: target.repositoryOwner, VERCEL_GIT_REPO_SLUG: target.repositoryName, VERCEL_GIT_COMMIT_REF: target.branch, NOWWW_STAGING_SUPABASE_PROJECT_REF: target.projectRef, DATABASE_URL: url(), HTTPS_PROXY: "http://synthetic-proxy.invalid:8080", NODE_EXTRA_CA_CERTS: "/synthetic-ca.pem" });

test("preview preparation is off by default and never even reads a database credential", () => {
  for (const flag of [undefined, "", "false"]) {
    let calls = 0;
    const env = { NOWWW_PREVIEW_MIGRATE: flag, get DATABASE_URL(): string { throw new Error("Unexpected credential access"); } };
    assert.deepEqual(preparePreviewDatabase(env, () => { calls++; return { status: 0 }; }), { skipped: true });
    assert.equal(calls, 0);
  }
});

test("only the reviewed preview branch, deployment environment and staging project can spawn migration", () => {
  for (const patch of [{ NOWWW_PREVIEW_MIGRATE: "TRUE" }, { NOWWW_PREVIEW_MIGRATE: " true" }, { VERCEL_ENV: "production" }, { VERCEL_ENV: "development" }, { VERCEL_ENV: undefined }, { VERCEL_PROJECT_ID: "prj_wrong" }, { VERCEL_PROJECT_ID: undefined }, { VERCEL_GIT_REPO_OWNER: "wrong-owner" }, { VERCEL_GIT_REPO_OWNER: undefined }, { VERCEL_GIT_REPO_SLUG: "wrong-repository" }, { VERCEL_GIT_REPO_SLUG: undefined }, { VERCEL_GIT_COMMIT_REF: "main" }, { VERCEL_GIT_COMMIT_REF: undefined }, { NOWWW_STAGING_SUPABASE_PROJECT_REF: "aqqpyfntmpjvonyfaimy" }, { NOWWW_STAGING_SUPABASE_PROJECT_REF: undefined }]) {
    let calls = 0;
    assert.throws(() => preparePreviewDatabase({ ...fixture(), ...patch }, () => { calls++; return { status: 0 }; }), /refused/);
    assert.equal(calls, 0);
  }
});

test("production, wrong role/project, pooled transaction port and ambiguous database URLs fail before spawning", () => {
  const invalid = [undefined, "not-a-url", url().replace("postgresql:", "https:"), url().replace(target.host, "db.aqqpyfntmpjvonyfaimy.supabase.co"), url().replace(target.host, `${target.host}.attacker.invalid`), url().replace(target.role, "postgres"), url().replace(target.projectRef, "aqqpyfntmpjvonyfaimy"), url().replace(":5432/", ":6543/"), url().replace(":5432/", "/"), url().replace("/postgres?", "/other?"), url() + "#fragment", url().replace(password, "short")];
  for (const DATABASE_URL of invalid) {
    let calls = 0;
    assert.throws(() => preparePreviewDatabase({ ...fixture(), DATABASE_URL }, () => { calls++; return { status: 0 }; }), /refused/);
    assert.equal(calls, 0);
  }
});

test("runtime certificate verification is mandatory and cannot be weakened by query parameters", () => {
  for (const query of ["", "?sslmode=disable", "?sslmode=require", "?sslmode=verify-full&sslmode=disable", "?sslmode=verify-full&sslaccept=accept_invalid_certs", "?sslmode=verify-full&options=anything", "?sslmode=verify-full&sslrootcert=anything", "?sslmode=verify-full&uselibpqcompat=true"]) {
    assert.throws(() => previewDatabaseMigrationPlan({ ...fixture(), DATABASE_URL: url().split("?")[0] + query }), /refused/);
  }
});

test("allowed preparation runs only the installed canonical Prisma CLI with child-only strict TLS", () => {
  const env = fixture(); const original = { ...env }; let calls = 0;
  const result = preparePreviewDatabase(env, (command, args, options) => {
    calls++;
    assert.equal(command, process.execPath);
    assert.match(args[0], /prisma[/\\]build[/\\]index\.js$/);
    assert.deepEqual(args.slice(1, 4), ["migrate", "deploy", "--schema"]);
    assert.match(args[4], /prisma[/\\]schema\.prisma$/);
    assert.equal(options.shell, false); assert.equal(options.stdio, "inherit");
    assert.equal(options.env.HTTPS_PROXY, env.HTTPS_PROXY); assert.equal(options.env.NODE_EXTRA_CA_CERTS, env.NODE_EXTRA_CA_CERTS);
    const child = new URL(options.env.DATABASE_URL!);
    assert.equal(child.searchParams.get("sslmode"), "require"); assert.equal(child.searchParams.get("sslaccept"), "strict");
    assert.equal(child.hostname, target.host); assert.equal(decodeURIComponent(child.password), password);
    return { status: 0 };
  });
  assert.deepEqual(result, { skipped: false }); assert.equal(calls, 1); assert.deepEqual(env, original);
});

test("migration failure, process signal and executor exceptions stop the build without retry or credential disclosure", () => {
  for (const behavior of ["nonzero", "signal", "error", "throws"]) {
    let calls = 0;
    assert.throws(() => preparePreviewDatabase(fixture(), () => {
      calls++;
      if (behavior === "throws") throw new Error(`private upstream ${password}`);
      return behavior === "nonzero" ? { status: 1 } : behavior === "signal" ? { status: null, signal: "SIGTERM" } : { status: null, error: new Error(password) };
    }), error => error instanceof Error && /build cannot continue/.test(error.message) && !error.message.includes(password));
    assert.equal(calls, 1);
  }
});
