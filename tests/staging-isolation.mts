import assert from "node:assert/strict";
import test from "node:test";
import { deploymentEvidence, PILOT_STAGING_PROJECT_REF, previewAuthIsolationHazards, previewDatabaseIsolationHazards } from "../lib/staging-isolation";
import { publicSupabaseConfig } from "../lib/supabase/config";

const ref = PILOT_STAGING_PROJECT_REF;
const clean = () => ({ VERCEL_ENV: "preview", NOWWW_STAGING_SUPABASE_PROJECT_REF: ref,
  NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  DATABASE_URL: `postgresql://postgres.${ref}:test%40password@aws-1-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require`,
});

test("the independently reviewed staging pool accepts runtime and session ports with TLS", () => {
  for (const port of ["5432", "6543"]) {
    const env = clean(); env.DATABASE_URL = env.DATABASE_URL.replace(":6543/", `:${port}/`);
    assert.deepEqual(previewDatabaseIsolationHazards(env), []);
    assert.deepEqual(previewAuthIsolationHazards(env), []);
  }
});
test("direct staging connections have a different verified host and username", () => {
  const env = clean();
  env.DATABASE_URL = `postgres://postgres:test@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`;
  assert.deepEqual(previewDatabaseIsolationHazards(env), []);
  env.DATABASE_URL = env.DATABASE_URL.replace("postgres:test", `postgres.${ref}:test`);
  assert.ok(previewDatabaseIsolationHazards(env).length);
});
test("a production or foreign project cannot be connected from preview even on the same pooler", () => {
  for (const replace of [
    (url: string) => url.replace(ref, "production_project"),
    (url: string) => url.replace("aws-1-eu-central-1", "aws-0-us-east-1"),
    (url: string) => url.replace("/postgres?", "/other?"),
    (url: string) => url.replace("postgresql:", "https:"),
    (url: string) => url.replace(":6543/", ":9999/"),
  ]) assert.ok(previewDatabaseIsolationHazards({ ...clean(), DATABASE_URL: replace(clean().DATABASE_URL) }).length);
});
test("missing or changed independent staging identity is refused", () => {
  for (const value of [undefined, "", "production_project", ` ${ref}`]) {
    const env = { ...clean(), NOWWW_STAGING_SUPABASE_PROJECT_REF: value };
    assert.ok(previewDatabaseIsolationHazards(env).length);
    assert.ok(previewAuthIsolationHazards(env).length);
  }
});
test("preview auth rejects production, lookalike, path and non-HTTPS origins", () => {
  for (const origin of [undefined, "https://production.supabase.co", `https://${ref}.supabase.co.evil.example`,
    `http://${ref}.supabase.co`, `https://${ref}.supabase.co/path`, `https://${ref}.supabase.co/`]) {
    assert.ok(previewAuthIsolationHazards({ ...clean(), NEXT_PUBLIC_SUPABASE_URL: origin }).length);
  }
});
test("TLS disabling, query identity overrides and duplicate options are refused", () => {
  const base = clean().DATABASE_URL.split("?")[0];
  for (const query of ["", "?sslmode=disable", "?sslmode=require&sslmode=disable", "?sslmode=require&host=evil.example",
    "?sslmode=require&password=other", "?sslmode=require&options=-c%20search_path=other", "?sslmode=no-verify"]) {
    assert.ok(previewDatabaseIsolationHazards({ ...clean(), DATABASE_URL: base + query }).length);
  }
  assert.deepEqual(previewDatabaseIsolationHazards({ ...clean(), DATABASE_URL: base + "?sslmode=require&pgbouncer=true&connection_limit=5" }), []);
});
test("malformed and credential-bearing inputs never appear in refusal messages", () => {
  for (const value of [undefined, "", "secret_value", clean().DATABASE_URL + "#secret_value", clean().DATABASE_URL + "\nsecret_value",
    clean().DATABASE_URL.replace("test%40password", "secret_value%XX"), clean().DATABASE_URL.replace("test%40password", "")]) {
    const hazards = previewDatabaseIsolationHazards({ ...clean(), DATABASE_URL: value });
    assert.ok(hazards.length); assert.doesNotMatch(hazards.join(" "), /secret_value|test%40password/);
  }
});
test("production and local database policies are unchanged by the preview boundary", () => {
  for (const environment of [undefined, "production", "development"]) {
    const env = { VERCEL_ENV: environment, DATABASE_URL: "existing-runtime-url" };
    assert.deepEqual(previewDatabaseIsolationHazards(env), []);
    assert.deepEqual(previewAuthIsolationHazards(env), []);
  }
});
test("runtime build evidence reports only valid platform provenance, not invented fallback versions", () => {
  const sha = "a".repeat(40);
  assert.deepEqual(deploymentEvidence({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_SHA: sha }), { environment: "preview", buildSha: sha });
  for (const invalid of [undefined, "", "latest", "a".repeat(39), sha + "\n", "secret_value"]) {
    assert.equal(deploymentEvidence({ VERCEL_GIT_COMMIT_SHA: invalid }).buildSha, null);
  }
  assert.deepEqual(deploymentEvidence({ VERCEL_ENV: "unknown" }), { environment: null, buildSha: null });
});
test("runtime client refuses a foreign preview database before network access", async () => {
  const keys = Object.keys(clean());
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    Object.assign(process.env, { ...clean(), DATABASE_URL: clean().DATABASE_URL.replace(ref, "production_project") });
    const { prisma } = await import("../lib/prisma");
    assert.throws(() => prisma.user, /Preview DATABASE_URL must identify the reviewed staging database/);
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  }
});

test("browser public auth uses the compiled preview target without relying on private server environment", () => {
  const keys = ["VERCEL_ENV", "NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV", "NOWWW_STAGING_SUPABASE_PROJECT_REF",
    "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    delete process.env.VERCEL_ENV; delete process.env.NOWWW_STAGING_SUPABASE_PROJECT_REF;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    process.env.NEXT_PUBLIC_NOWWW_DEPLOYMENT_ENV = "preview";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-public-key";
    Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://production.supabase.co";
    assert.equal(publicSupabaseConfig(), null);
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${ref}.supabase.co`;
    assert.deepEqual(publicSupabaseConfig(), { url: `https://${ref}.supabase.co`, key: "synthetic-public-key" });
  } finally {
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor); else Reflect.deleteProperty(globalThis, "window");
  }
});
