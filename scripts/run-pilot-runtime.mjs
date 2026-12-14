// Existing APKs run their original assertions; fresh APKs run current source.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { observeAdbFailures } from "./pilot-adb-diagnostics.mjs";
import { collectPilotForeground } from "./pilot-foreground-diagnostics.mjs";

const execute = promisify(execFile);

const existing = process.env.NOWWW_PILOT_REUSE_ARTIFACT === "true";
let runtime;
let runtimeSdk;
let adbDiagnostics;
try {
  const output = process.env.NOWWW_PILOT_ARTIFACT_DIR;
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  assert.ok(output && sdk);
  runtimeSdk = sdk;
  adbDiagnostics = observeAdbFailures(sdk);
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
  const failure = adbDiagnostics?.failure();
  // Archived assertions may not expose this function; never log raw XML or labels.
  const observed = reason === "screen_not_rendered" ? runtime?.runtimeScreenFailure?.() : null;
  const allowedScreenStates = new Set(["hierarchy_unavailable", "pilot_package_absent", "pilot_labels_missing"]);
  const screen = observed && allowedScreenStates.has(observed.state) &&
    Number.isInteger(observed.matched) && Number.isInteger(observed.required) &&
    observed.matched >= 0 && observed.matched < observed.required && observed.required <= 10
    ? ` screenObservation=${observed.state} expectedLabelsSeen=${observed.matched}/${observed.required}`
    : "";
  let foreground = "";
  if (runtimeSdk && reason === "screen_not_rendered" && /^home_(?:light|dark)$/.test(safePhase)) {
    const state = await collectPilotForeground(async args => {
      const { stdout } = await execute(path.join(runtimeSdk, "platform-tools", "adb"), args,
        { encoding: "utf8", timeout: 5000, maxBuffer: 2 * 1024 * 1024 });
      return stdout;
    });
    foreground = ` foregroundActivity=${state.activity} focusedWindow=${state.focus} pilotProcess=${state.process}`;
  }
  let crashCheck = "unavailable";
  if (runtimeSdk && typeof runtime?.nativeCrash === "function") {
    try {
      const log = execFileSync(path.join(runtimeSdk, "platform-tools", "adb"),
        ["logcat", "-d", "-s", "AndroidRuntime:E", "ReactNativeJS:E"],
        { encoding: "utf8", timeout: 15000, maxBuffer: 12 * 1024 * 1024 });
      crashCheck = runtime.nativeCrash(log) ? "detected" : "not_detected";
    } catch { /* Preserve the original failure without exporting device logs. */ }
  }
  const command = failure
    ? ` adbCommand=${failure.command} commandReason=${failure.reason} exitCode=${failure.exitCode ?? "none"} commandSignal=${failure.signal ?? "none"}`
    : " adbCommand=unavailable";
  console.error(`::error title=Android pilot runtime::reason=${reason} phase=${safePhase} source=${existing ? "archived_apk" : "current_apk"}${command}${screen}${foreground} nativeCrash=${crashCheck}; no raw logs or screen contents were exported`);
  process.exitCode = 1;
} finally {
  adbDiagnostics?.dispose();
}
