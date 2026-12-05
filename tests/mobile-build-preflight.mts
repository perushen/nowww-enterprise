import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../mobile/scripts/preflight-build.mjs", import.meta.url));
type ConfigFixtureContext = {
  config: Record<string, unknown>;
  projectRoot: string;
  staticConfigPath: string | null;
  packageJsonPath: string | null;
};
type ResolvedConfigFixture = {
  owner?: string;
  extra?: {
    inherited?: string;
    eas: { projectId?: string; inherited?: string };
  };
};
// The mobile package is CommonJS; use its actual default export through tsx.
// Keep the root web typecheck independent of the native SDK's type graph.
const nowwwExpoConfig = createRequire(import.meta.url)("../mobile/app.config.ts").default as (context: ConfigFixtureContext) => ResolvedConfigFixture;
const fixtureProjectId = "10000000-0000-4000-8000-000000000001";

function preflight(options: { profile?: string; projectId?: string; db?: string; missingAuth?: boolean; build?: Record<string, unknown>; googleFile?: string; firebase?: unknown; anonKey?: string; dotenv?: Record<string, string>; dotenvFiles?: Record<string, Record<string, string>>; expectedChildAuth?: Record<string, string> } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "nowww-mobile-preflight-"));
  try {
    const config = {
      extra: { eas: { projectId: options.projectId ?? fixtureProjectId }, apiUrl: "https://api.fixture.invalid" },
      android: { package: "co.za.nowww.app", googleServicesFile: options.firebase ? "./google-services.json" : options.googleFile },
      ios: { bundleIdentifier: "co.za.nowww.app" },
    };
    writeFileSync(join(directory, "config.json"), JSON.stringify(config));
    if (options.dotenv) writeFileSync(join(directory, ".env.local"), Object.entries(options.dotenv).map(([name, value]) => `${name}=${value}`).join("\n"));
    for (const [name, values] of Object.entries(options.dotenvFiles ?? {})) writeFileSync(join(directory, name), Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n"));
    if (options.firebase) writeFileSync(join(directory, "google-services.json"), JSON.stringify(options.firebase));
    writeFileSync(join(directory, "eas.json"), JSON.stringify({ build: options.build ?? { preview: { distribution: "internal" } } }));
    const npx = join(directory, "npx");
    writeFileSync(npx, `#!${process.execPath}\nconst fs = require('node:fs'); const expected = ${JSON.stringify(options.expectedChildAuth ?? {})}; if (Object.entries(expected).some(([name, value]) => process.env[name] !== value)) process.exit(1); process.stdout.write(fs.readFileSync('config.json'));\n`);
    chmodSync(npx, 0o755);
    const hook = join(directory, "fetch.mjs");
    writeFileSync(hook, `globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, service: 'nowww-enterprise', db: ${JSON.stringify(options.db ?? "up")} }) });\n`);
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${directory}:${process.env.PATH}`, NODE_OPTIONS: `--import=${hook}` };
    for (const name of ["NODE_ENV", "BABEL_ENV", "EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "GOOGLE_SERVICES_JSON", "EAS_PROJECT_ID", "EXPO_OWNER", "EAS_UPDATE_URL", "EXPO_NO_DOTENV", "__EXPO_ENV_LOADED", "EXPO_UNSAFE_DOTENV_KEYS", "DEBUG"]) delete env[name];
    if (!options.missingAuth) {
      env.EXPO_PUBLIC_SUPABASE_URL = "https://fixture.supabase.invalid";
      env.EXPO_PUBLIC_SUPABASE_ANON_KEY = options.anonKey ?? "isolated-public-anon-fixture";
    }
    const result = spawnSync(process.execPath, [script, options.profile ?? "preview"], { cwd: directory, env, encoding: "utf8", timeout: 10_000 });
    assert.equal(result.error, undefined);
    return { status: result.status, output: result.stdout + result.stderr };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("native preflight rejects an unknown build profile even when Expo has an API URL", () => {
  const result = preflight({ profile: "typo" });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /no.*typo.*build profile/i);
});

test("native preflight rejects a project identifier that is not an Expo project UUID", () => {
  const result = preflight({ projectId: "made-up-project" });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /project.*UUID/i);
});

test("native preflight rejects HTTP success when the API database is down", () => {
  const result = preflight({ db: "down" });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /database.*down|db.*down/i);
});

test("native preflight maps a custom internal build profile to the preview EAS environment", () => {
  const result = preflight({ profile: "pilot", missingAuth: true, build: { pilot: { distribution: "internal" } } });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /"preview" environment/);
  assert.match(result.output, /remote EAS.*unverified/i);
});

test("native preflight cannot accept a Firebase file path that does not exist", () => {
  const result = preflight({ googleFile: "/no-fixture-google-services.json" });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /google-services.*not.*exist|Firebase.*not.*exist/i);
});

test("passing local native configuration checks makes no account, APK or device claim", () => {
  const result = preflight();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /local.*checks passed/i);
  assert.match(result.output, /EAS.*credentials.*unverified/i);
  assert.doesNotMatch(result.output, /Safe to build/);
});

test("native preflight rejects a Firebase file for another Android application", () => {
  const result = preflight({ firebase: { project_info: { project_number: "fixture-sender" }, client: [{ client_info: { android_client_info: { package_name: "invalid.fixture.otherapp" } } }] } });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /Firebase.*does not describe.*package/);
});

test("native preflight resolves inherited profile environments and development client checks", () => {
  const result = preflight({ profile: "device", missingAuth: true, build: { base: { distribution: "internal", developmentClient: true }, device: { extends: "base" } } });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /"development" environment/);
});

test("native preflight rejects a server Supabase credential without exposing it", () => {
  const anonKey = `fixture.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.isolated-signature`;
  const result = preflight({ anonKey });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /server credential/);
  assert.ok(!result.output.includes(anonKey));
});

test("an explicitly empty build profile auth variable cannot fall back to a shell value", () => {
  const result = preflight({ build: { preview: { distribution: "internal", env: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "" } } }, dotenv: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "isolated-dotenv-public-key" }, expectedChildAuth: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "" } });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /EXPO_PUBLIC_SUPABASE_ANON_KEY is not set/);
});

test("Expo dotenv public auth is checked and passed to config resolution without being printed", () => {
  const dotenv = { EXPO_PUBLIC_SUPABASE_URL: "https://dotenv.fixture.invalid", EXPO_PUBLIC_SUPABASE_ANON_KEY: "isolated-dotenv-public-key" };
  const result = preflight({ missingAuth: true, dotenv, expectedChildAuth: dotenv });
  assert.equal(result.status, 0, result.output);
  for (const value of Object.values(dotenv)) assert.ok(!result.output.includes(value));
});

test("a server Supabase credential in .env.local is rejected without exposing it", () => {
  const dotenv = { EXPO_PUBLIC_SUPABASE_URL: "https://dotenv.fixture.invalid", EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_isolated-dotenv-server-fixture" };
  const result = preflight({ missingAuth: true, dotenv, expectedChildAuth: dotenv });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /server credential/);
  for (const value of Object.values(dotenv)) assert.ok(!result.output.includes(value));
});

test("release bundles check .env.production and reject its server credential despite safe development auth", () => {
  const productionAuth = { EXPO_PUBLIC_SUPABASE_URL: "https://release.fixture.invalid", EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_isolated-release-fixture" };
  const dotenvFiles = { ".env.production": productionAuth, ".env.development": { EXPO_PUBLIC_SUPABASE_URL: "https://dev.fixture.invalid", EXPO_PUBLIC_SUPABASE_ANON_KEY: "isolated-development-public-fixture" } };
  for (const profile of ["preview", "production", "pilot", "development"]) {
    const result = preflight({ profile, missingAuth: true, dotenvFiles, build: { [profile]: { distribution: profile === "production" ? "store" : "internal" } } });
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, /server credential/);
    assert.doesNotMatch(result.output, /config does not resolve/);
    for (const values of Object.values(dotenvFiles)) for (const value of Object.values(values)) assert.ok(!result.output.includes(value));
  }
});

test("an inherited development client checks .env.development rather than release dotenv auth", () => {
  const developmentAuth = { EXPO_PUBLIC_SUPABASE_URL: "https://dev.fixture.invalid", EXPO_PUBLIC_SUPABASE_ANON_KEY: "isolated-development-public-fixture" };
  const result = preflight({ profile: "device", missingAuth: true, build: { base: { distribution: "internal", developmentClient: true }, device: { extends: "base" } }, dotenvFiles: { ".env.development": developmentAuth, ".env.production": { EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_unused-release-fixture" } }, expectedChildAuth: { ...developmentAuth, NODE_ENV: "development" } });
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /server credential|unused-release-fixture/);
});

test("shell auth overrides Expo dotenv auth in both checks and config resolution", () => {
  const result = preflight({ dotenv: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_unused-dotenv-fixture" }, expectedChildAuth: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "isolated-public-anon-fixture" } });
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /server credential|unused-dotenv-fixture/);
});

test("profile auth overrides shell and Expo dotenv auth in both checks and config resolution", () => {
  const anonKey = "isolated-profile-public-key";
  const result = preflight({ anonKey: "sb_secret_unused-shell-fixture", dotenv: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_unused-dotenv-fixture" }, build: { preview: { distribution: "internal", env: { EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey } } }, expectedChildAuth: { EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey } });
  assert.equal(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /server credential|unused-shell-fixture|unused-dotenv-fixture|isolated-profile-public-key/);
});

test("a matching local Firebase file does not establish EAS delivery, FCM credentials or handset push", () => {
  const result = preflight({ firebase: { project_info: { project_number: "isolated-sender-fixture" }, client: [{ client_info: { android_client_info: { package_name: "co.za.nowww.app" } } }] } });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /local Firebase Android file matches/);
  assert.match(result.output, /EAS.*delivery.*FCM.*unverified/);
  assert.match(result.output, /Git-ignored.*supplied separately/);
  assert.match(result.output, /handset check/);
  assert.ok(!result.output.includes("isolated-sender-fixture"));
  assert.doesNotMatch(result.output, /required for an organisation/);
});

test("missing project binding directs reuse before queueing without proposing project creation", () => {
  const result = preflight({ projectId: "" });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /existing EAS project UUID/);
  assert.match(result.output, /before queueing/);
  assert.doesNotMatch(result.output, /eas init|after queueing/);
});

test("dynamic Expo config preserves the supplied project binding and inherited extra fields", () => {
  const staticConfig = JSON.parse(readFileSync(new URL("../mobile/app.json", import.meta.url), "utf8")).expo;
  assert.equal(staticConfig.extra.eas.projectId, "153effdb-7222-468e-a3cb-2d5c18ab2bbc");
  const previousId = process.env.EAS_PROJECT_ID;
  const previousOwner = process.env.EXPO_OWNER;
  try {
    delete process.env.EAS_PROJECT_ID;
    delete process.env.EXPO_OWNER;
    const config = { ...staticConfig, owner: "inherited-fixture-owner", extra: { ...staticConfig.extra, inherited: "fixture-extra", eas: { ...staticConfig.extra.eas, inherited: "fixture-eas" } } };
    const context = { config, projectRoot: "/unused-fixture-project", staticConfigPath: null, packageJsonPath: null };
    const resolved = nowwwExpoConfig(context);
    assert.equal(resolved.extra?.eas.projectId, staticConfig.extra.eas.projectId);
    assert.equal(resolved.extra?.inherited, "fixture-extra");
    assert.equal(resolved.extra?.eas.inherited, "fixture-eas");
    assert.equal(resolved.owner, "inherited-fixture-owner");
    process.env.EAS_PROJECT_ID = fixtureProjectId;
    process.env.EXPO_OWNER = "override-fixture-owner";
    const overridden = nowwwExpoConfig(context);
    assert.equal(overridden.extra?.eas.projectId, fixtureProjectId);
    assert.equal(overridden.owner, "override-fixture-owner");
  } finally {
    if (previousId === undefined) delete process.env.EAS_PROJECT_ID;
    else process.env.EAS_PROJECT_ID = previousId;
    if (previousOwner === undefined) delete process.env.EXPO_OWNER;
    else process.env.EXPO_OWNER = previousOwner;
  }
});
