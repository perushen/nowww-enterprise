// Existing APKs run their original assertions; fresh APKs run current source.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const existing = process.env.NOWWW_PILOT_REUSE_ARTIFACT === "true";
let runtime;
try {
  const output = process.env.NOWWW_PILOT_ARTIFACT_DIR;
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  assert.ok(output && sdk);
  const evidencePath = path.join(output, "build-evidence.json");
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  const apiLevel = Number(execFileSync(path.join(sdk, "platform-tools", "adb"), ["shell", "getprop", "ro.build.version.sdk"], { encoding: "utf8", timeout: 15000 }).trim());
  assert.ok(Number.isInteger(apiLevel) && apiLevel >= evidence.minimumSdk);
  assert.equal(apiLevel, Number(process.env.NOWWW_PILOT_EMULATOR_API_LEVEL));
  await writeFile(evidencePath, JSON.stringify({ ...evidence, emulatorVerified: false, emulatorApiLevel: apiLevel }, null, 2));
  runtime = await import(existing
    ? "../coverage/pilot-runtime-source/verify-pilot-emulator.mjs"
    : "../mobile/scripts/verify-pilot-emulator.mjs");
  await runtime.main();
  const verified = JSON.parse(await readFile(evidencePath, "utf8"));
  await writeFile(evidencePath, JSON.stringify({ ...verified, emulatorApiLevel: apiLevel, emulatorApiLevelReadFromDevice: true }, null, 2));
} catch (error) {
  const failures = {
    "Expected anonymous screen did not render": "screen_not_rendered",
    "Native runtime error": "native_crash",
    "The installed app must render its selected background palette": "incorrect_palette",
    "Public sign-in bindings must be available": "missing_public_auth",
  };
  const message = error instanceof Error ? error.message : "";
  const reason = Object.entries(failures).find(([prefix]) => message.startsWith(prefix))?.[1] || "runtime_prerequisite_or_command";
  const phase = runtime?.runtimePhase?.();
  const safePhase = typeof phase === "string" && /^[a-z_]{1,48}$/.test(phase) ? phase : "unknown";
  console.error(`::error title=Android pilot runtime::reason=${reason} phase=${safePhase} source=${existing ? "archived_apk" : "current_apk"}; no raw logs or screen contents were exported`);
  process.exitCode = 1;
}
