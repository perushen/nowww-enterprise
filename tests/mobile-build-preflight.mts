import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../mobile/scripts/preflight-build.mjs", import.meta.url));
const fixtureProjectId = "10000000-0000-4000-8000-000000000001";

function preflight(options: { profile?: string; projectId?: string; db?: string; missingAuth?: boolean; build?: Record<string, unknown>; googleFile?: string; firebase?: unknown; anonKey?: string } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "nowww-mobile-preflight-"));
  try {
    const config = {
      extra: { eas: { projectId: options.projectId ?? fixtureProjectId }, apiUrl: "https://api.fixture.invalid" },
      android: { package: "co.za.nowww.app", googleServicesFile: options.firebase ? "./google-services.json" : options.googleFile },
      ios: { bundleIdentifier: "co.za.nowww.app" },
    };
    writeFileSync(join(directory, "config.json"), JSON.stringify(config));
    if (options.firebase) writeFileSync(join(directory, "google-services.json"), JSON.stringify(options.firebase));
    writeFileSync(join(directory, "eas.json"), JSON.stringify({ build: options.build ?? { preview: { distribution: "internal" } } }));
    const npx = join(directory, "npx");
    writeFileSync(npx, `#!${process.execPath}\nconst fs = require('node:fs'); process.stdout.write(fs.readFileSync('config.json'));\n`);
    chmodSync(npx, 0o755);
    const hook = join(directory, "fetch.mjs");
    writeFileSync(hook, `globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, service: 'nowww-enterprise', db: ${JSON.stringify(options.db ?? "up")} }) });\n`);
    const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${directory}:${process.env.PATH}`, NODE_OPTIONS: `--import=${hook}` };
    for (const name of ["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "GOOGLE_SERVICES_JSON", "EAS_PROJECT_ID", "EXPO_OWNER", "EAS_UPDATE_URL"]) delete env[name];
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
  const result = preflight({ build: { preview: { distribution: "internal", env: { EXPO_PUBLIC_SUPABASE_ANON_KEY: "" } } } });
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /EXPO_PUBLIC_SUPABASE_ANON_KEY is not set/);
});
