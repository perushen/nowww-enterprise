import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { cp, copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mobilePublicConfig } from "../../lib/mobile-public-config";
import { assertRidePushBuildMode, ridePushRehearsal, verifyRidePushExpoConfig } from "./ride-push-rehearsal.mjs";

let stage = "inputs";
function checkpoint(next: string) {
  stage = next;
  console.log(`::notice title=Android pilot build::stage=${stage}`);
}
process.on("uncaughtException", () => {
  console.error(`::error title=Android pilot build::stage=${stage} failed; provider bindings and upstream responses were not logged`);
  process.exit(1);
});

// This builds an isolated internal app, never the production package/signature.
const root = fileURLToPath(new URL("../..", import.meta.url));
const preflight = assertRidePushBuildMode(process.env, process.argv.slice(2));
const origin = new URL(process.env.NOWWW_PILOT_API_ORIGIN || "https://nowww.co.za");
assert.ok(origin.protocol === "https:" && !origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === "/", "Use the intended HTTPS API origin without credentials or a path");
const architectures = process.env.NOWWW_PILOT_ARCHITECTURES || "arm64-v8a";
assert.ok(["arm64-v8a", "x86_64", "arm64-v8a,x86_64"].includes(architectures), "Choose a supported pilot architecture");
const output = path.resolve(process.env.NOWWW_PILOT_ARTIFACT_DIR || path.join(root, "coverage", "pilot-android"));
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!preflight) assert.ok(sdk, "Install the Android SDK first and bind ANDROID_HOME");

checkpoint("ride_push_inputs");
const ridePush = await ridePushRehearsal(process.env, origin);
checkpoint("public_bootstrap");
const response = await fetch(new URL("/api/mobile/config", origin), { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000) });
assert.ok(response.ok, "The reviewed mobile bootstrap must be deployed before building");
const payload = await response.json();
assert.ok(payload.configured && typeof payload.supabaseUrl === "string" && typeof payload.supabaseAnonKey === "string", "Public sign-in configuration is unavailable");
const config = mobilePublicConfig({ url: payload.supabaseUrl, key: payload.supabaseAnonKey });
assert.ok(config, "Bootstrap must contain an eligible anonymous public credential");
if (ridePush) assert.equal(new URL(config.supabaseUrl).origin, ridePush.supabaseOrigin, "Refusing non-staging Supabase project");
checkpoint("upstream_auth");
const settingsResponse = await fetch(new URL("/auth/v1/settings", config.supabaseUrl), {
  headers: { apikey: config.supabaseAnonKey }, redirect: "error", signal: AbortSignal.timeout(15000),
});
assert.ok(settingsResponse.ok, "The intended authentication service must accept its public client key");

if (preflight) {
  console.log("Android staging preflight passed: isolated API and public auth accepted; staging Expo and Firebase inputs matched locally.");
  console.log("No package built. Remote Expo/FCM credentials, push delivery, handset behavior, and payments were not checked.");
  process.exit(0);
}

checkpoint("isolated_profile");
const workspace = await mkdtemp(path.join(tmpdir(), "nowww-pilot-android-"));
process.once("exit", () => { try { rmSync(workspace, { recursive: true, force: true }); } catch {} });
const directory = path.join(workspace, "mobile");
// Metro and mobile imports both resolve shared NOWWW code from ../lib.
await cp(path.join(root, "lib"), path.join(workspace, "lib"), { recursive: true });
const source = path.join(root, "mobile");
const excluded = new Set(["node_modules", "android", "ios", ".expo", ".git", "dist", "coverage", "google-services.json"]);
await cp(source, directory, {
  recursive: true,
  filter: entry => {
    const parts = path.relative(source, entry).split(path.sep);
    return !parts.some(part => excluded.has(part) || part.startsWith(".env"));
  },
});
await symlink(path.join(source, "node_modules"), path.join(directory, "node_modules"), "dir");
if (ridePush) await writeFile(path.join(directory, "ride-rehearsal-firebase.json"), ridePush.file, { mode: 0o600 });
await rename(path.join(directory, "app.config.ts"), path.join(directory, "app.production-config.ts"));
await writeFile(path.join(directory, "app.config.ts"), `import production from "./app.production-config.ts";
import type { ConfigContext } from "expo/config";
export default (context: ConfigContext) => {
  const config = production(context);
  return { ...config, name: "nowww Pilot", scheme: "nowww-pilot", android: { ...config.android,
    package: "co.za.nowww.app.pilot", googleServicesFile: ${JSON.stringify(ridePush ? "./ride-rehearsal-firebase.json" : undefined)},
    intentFilters: ${ridePush ? "[]" : "config.android?.intentFilters?.map(filter => ({ ...filter, autoVerify: false }))"}
  }, ${ridePush ? `updates: { enabled: false },` : ""} extra: { ...config.extra, internalPilot: true } };
};
`);
const environment = {
  ...process.env, CI: "1", NODE_ENV: "production", EXPO_NO_TELEMETRY: "1", EXPO_NO_DOTENV: "1",
  ...(ridePush ? { EAS_PROJECT_ID: ridePush.expoProjectId, EAS_UPDATE_URL: "" } : {}),
  EXPO_PUBLIC_API_URL: origin.origin, EXPO_PUBLIC_SUPABASE_URL: config.supabaseUrl,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: config.supabaseAnonKey,
};
function run(command: string, args: string[], cwd = directory, capture = false) {
  return execFileSync(command, args, { cwd, env: environment, encoding: "utf8", stdio: capture ? "pipe" : "inherit", maxBuffer: 8 * 1024 * 1024 });
}
checkpoint("expo_prebuild");
run(process.execPath, [path.join(source, "node_modules", "expo", "bin", "cli"), "prebuild", "--platform", "android", "--no-install"]);
const android = path.join(directory, "android");
const wrapperPath = path.join(android, "gradle", "wrapper", "gradle-wrapper.properties");
let wrapper = await readFile(wrapperPath, "utf8");
const version = wrapper.match(/gradle-([0-9.]+)-bin\.zip/)?.[1];
assert.ok(version, "Expected an official Gradle binary distribution");
checkpoint("gradle_checksum");
const checksumResponse = await fetch(`https://services.gradle.org/distributions/gradle-${version}-bin.zip.sha256`, { signal: AbortSignal.timeout(15000) });
assert.ok(checksumResponse.ok, "Official Gradle checksum must be reachable");
const checksum = (await checksumResponse.text()).trim();
assert.match(checksum, /^[a-f0-9]{64}$/i);
wrapper = wrapper.replace(/^distributionSha256Sum=.*\n?/m, "");
await writeFile(wrapperPath, `${wrapper.trim()}\ndistributionSha256Sum=${checksum}\n`);

// A unique test certificate, not the publicly shared template key. The private
// keystore stays in the temporary build directory and is never an artifact.
const keystore = path.join(android, "app", "debug.keystore");
checkpoint("internal_certificate");
await rm(keystore, { force: true });
run("keytool", ["-genkeypair", "-noprompt", "-keystore", keystore, "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048", "-validity", "365", "-storepass", "android", "-keypass", "android", "-dname", "CN=NOWWW Internal Pilot"], android, true);

checkpoint("gradle_compile");
run(path.join(android, "gradlew"), [":app:assembleRelease", `-PreactNativeArchitectures=${architectures}`, "--no-daemon", "--console=plain", "--max-workers=2"], android);
checkpoint("apk_verification");
const apk = path.join(android, "app", "build", "outputs", "apk", "release", "app-release.apk");
assert.ok(sdk, "Android packaging requires the SDK");
const tools = path.join(sdk, "build-tools", "36.0.0");
const signature = run(path.join(tools, "apksigner"), ["verify", "--verbose", "--print-certs", apk], android, true);
assert.match(signature, /Verified using v[23] scheme[^\n]*true/);
const badging = run(path.join(tools, "aapt"), ["dump", "badging", apk], android, true);
assert.match(badging, /package: name='co\.za\.nowww\.app\.pilot'/);
const minimumSdk = Number(badging.match(/sdkVersion:'(\d+)'/)?.[1]);
assert.ok(minimumSdk > 0);
const bundle = execFileSync("unzip", ["-p", apk, "assets/index.android.bundle"], { maxBuffer: 24 * 1024 * 1024 });
assert.ok(bundle.length > 100000, "Standalone APK must embed its JavaScript/Hermes bundle");
assert.ok(bundle.includes(Buffer.from(config.supabaseUrl)) && bundle.includes(Buffer.from(config.supabaseAnonKey)), "Compiled APK must contain the validated public sign-in bindings");
assert.ok(bundle.includes(Buffer.from(origin.origin)), "Compiled API must be the intended deployed origin");
if (ridePush) {
  const embeddedConfig = execFileSync("unzip", ["-p", apk, "assets/app.config"], { encoding: "utf8", maxBuffer: 128 * 1024 });
  verifyRidePushExpoConfig(JSON.parse(embeddedConfig), ridePush);
  const apkResources = execFileSync("unzip", ["-p", apk, "resources.arsc"], { maxBuffer: 20 * 1024 * 1024 });
  for (const name of ["gcm_defaultSenderId", "google_app_id"]) {
    assert.ok(apkResources.includes(Buffer.from(name)) || apkResources.includes(Buffer.from(name, "utf16le")), "Push rehearsal package lacks Firebase resources");
  }
}
const bytes = await readFile(apk);
const digest = createHash("sha256").update(bytes).digest("hex");
await mkdir(output, { recursive: true });
await copyFile(apk, path.join(output, "nowww-pilot.apk"));
await writeFile(path.join(output, "SHA256SUMS"), `${digest}  nowww-pilot.apk\n`);
await writeFile(path.join(output, "build-evidence.json"), JSON.stringify({
  packageId: "co.za.nowww.app.pilot", sourceCommit: process.env.GITHUB_SHA || run("git", ["rev-parse", "HEAD"], root, true).trim(),
  apiOrigin: origin.origin, architectures, minimumSdk, apkBytes: bytes.length, sha256: digest,
  signed: true, signingPurpose: "unique internal test certificate; not production signing",
  certificateSha256: signature.match(/certificate SHA-256 digest: ([a-f0-9]+)/i)?.[1] ?? null,
  embeddedBundleVerified: true, publicAuthBindingsVerified: true, upstreamAuthVerified: true,
  emulatorVerified: false, handsetVerified: false, firebasePushConfigured: Boolean(ridePush), stagingExpoBindingVerified: Boolean(ridePush), pushDeliveryVerified: false, realPaymentsVerified: false,
}, null, 2));
// The verified artifact is independent of this generated project. Remove its
// private test keystore and large native objects before emulator provisioning.
await rm(workspace, { recursive: true, force: true });
console.log(`Verified internal APK and evidence saved to ${output}. Handset and push delivery remain unverified.`);
