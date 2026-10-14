import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { observeAdbFailures } from "../scripts/pilot-adb-diagnostics.mjs";

const execute = promisify(execFile);
const secret = "synthetic-private-token-person@example.invalid";
const fakeSource = `#!${process.execPath}
const mode = process.env.FAKE_ADB_MODE;
if (mode === "timeout") setInterval(() => {}, 1000);
else if (mode === "signal") process.kill(process.pid, "SIGTERM");
else {
  const outputs = {
    success: ["unchanged stdout", "unchanged stderr", 0],
    offline: ["", "error: device offline\\n${secret}", 1],
    unauthorized: ["", "error: device unauthorized\\n${secret}", 1],
    unavailable: ["", "error: no devices/emulators found", 1],
    ambiguous: ["", "error: more than one device/emulator", 1],
    idle: ["ERROR: could not get idle state.\\n${secret}", "", 0],
    nonzero: ["${secret}", "${secret}", 9],
    private: ["error: device offline\\n${secret}", "error: device offline\\n${secret}", 9],
    xml: ["error: device offline\\n${secret}", "", 9],
    afterlimit: ["", "x".repeat(4096) + "error: device offline", 1],
  };
  const [out, err, code] = outputs[mode];
  process.stdout.write(out); process.stderr.write(err); process.exitCode = code;
}
`;
async function fixture(run: (sdk: string, adb: string) => Promise<void>, create = true) {
  const sdk = await mkdtemp(path.join(os.tmpdir(), "nowww-fake-adb-"));
  const adb = path.join(sdk, "platform-tools", "adb");
  try {
    await mkdir(path.dirname(adb));
    if (create) await writeFile(adb, fakeSource, { mode: 0o700 });
    await run(sdk, adb);
  } finally { await rm(sdk, { recursive: true, force: true }); }
}
// These fixture executables use only this mode. Inheriting proxy/bootstrap
// options would add Node startup warnings to the deliberately exact output.
function options(mode: string) { return { env: { NODE_ENV: "test" as const, FAKE_ADB_MODE: mode }, timeout: 3000 }; }
async function fail(adb: string, args: string[], mode: string) {
  let caught: Error & { stdout?: string; stderr?: string } | undefined;
  try { await execute(adb, args, options(mode)); } catch (error) { caught = error as typeof caught; }
  assert.ok(caught, "The fake adb must fail");
  return caught;
}

test("diagnostics leave promisified execFile stdout/stderr unchanged and ignore success", async () => fixture(async (sdk, adb) => {
  const observer = observeAdbFailures(sdk);
  try {
    const output = await execute(adb, ["shell", "uiautomator", "dump", secret], options("success"));
    assert.deepEqual(output, { stdout: "unchanged stdout", stderr: "unchanged stderr" });
    assert.equal(observer.failure(), null);
  } finally { observer.dispose(); }
}));

for (const [mode, reason] of [["offline", "device_offline"], ["unauthorized", "device_unauthorized"], ["unavailable", "device_unavailable"], ["ambiguous", "device_ambiguous"], ["nonzero", "command_nonzero"]]) {
  test(`diagnostics classify ${mode} without exporting command args or output`, async () => fixture(async (sdk, adb) => {
    const observer = observeAdbFailures(sdk);
    try {
      const error = await fail(adb, ["shell", "uiautomator", "dump", secret], mode);
      assert.deepEqual(observer.failure(), { command: "ui_dump", reason, exitCode: mode === "nonzero" ? 9 : 1, signal: null });
      assert.equal(JSON.stringify(observer.failure()).includes(secret), false);
      if (mode === "nonzero") { assert.equal(error.stdout, secret); assert.equal(error.stderr, secret); }
      const copy = observer.failure()!; copy.reason = "changed_by_caller";
      assert.equal(observer.failure()!.reason, reason);
    } finally { observer.dispose(); }
  }));
}

test("uiautomator idle diagnostics survive a later generic cat failure", async () => fixture(async (sdk, adb) => {
  const observer = observeAdbFailures(sdk);
  try {
    const output = await execute(adb, ["shell", "uiautomator", "dump", secret], options("idle"));
    assert.equal(output.stdout, `ERROR: could not get idle state.\n${secret}`);
    await fail(adb, ["shell", "cat", secret], "nonzero");
    assert.deepEqual(observer.failure(), { command: "ui_dump", reason: "ui_dump_idle_failure", exitCode: 0, signal: null });
  } finally { observer.dispose(); }
}));

for (const [create, reason] of [[false, "executable_missing"], [true, "executable_denied"]] as const) {
  test(`diagnostics identify ${reason} before the child spawn event`, async () => fixture(async (sdk, adb) => {
    if (create) await chmod(adb, 0o600);
    const observer = observeAdbFailures(sdk);
    try {
      await assert.rejects(execute(adb, ["shell", "uiautomator", "dump", secret], options("success")));
      assert.equal(observer.failure()!.reason, reason);
      assert.equal(observer.failure()!.command, "ui_dump");
      assert.equal(observer.failure()!.signal, null);
    } finally { observer.dispose(); }
  }, create));
}

test("diagnostics distinguish an external signal from a bounded execFile kill", async () => fixture(async (sdk, adb) => {
  for (const mode of ["signal", "timeout"]) {
    const observer = observeAdbFailures(sdk);
    try {
      await assert.rejects(execute(adb, ["shell", "uiautomator", "dump"], { ...options(mode), timeout: mode === "timeout" ? 100 : 3000 }));
      assert.deepEqual(observer.failure(), { command: "ui_dump", reason: mode === "timeout" ? "command_timeout_or_killed" : "command_signalled", exitCode: null, signal: "SIGTERM" });
    } finally { observer.dispose(); }
  }
}));

test("diagnostics ignore unrelated executables and disposal prevents later observations", async () => fixture(async (sdk, adb) => {
  const observer = observeAdbFailures(sdk);
  await assert.rejects(execute(process.execPath, ["-e", `process.stderr.write(${JSON.stringify(secret)});process.exit(1)`]));
  assert.equal(observer.failure(), null);
  observer.dispose(); observer.dispose();
  await fail(adb, ["shell", "uiautomator", "dump", secret], "offline");
  assert.equal(observer.failure(), null);
}));

for (const [label, args] of [
  ["logcat", ["logcat", "-d"]], ["screenshot", ["exec-out", "screencap", "-p"]],
  ["UI XML", ["shell", "cat", secret]], ["unknown command", ["shell", secret]],
] as Array<[string, string[]]>) {
  test(`diagnostics do not interpret private stdout for ${label}`, async () => fixture(async (sdk, adb) => {
    const observer = observeAdbFailures(sdk);
    try {
      // Private stdout can contain diagnostic-looking words. XML stderr alone
      // remains a diagnostic stream, while its stdout must never be captured.
      const error = await fail(adb, args, label === "UI XML" ? "xml" : "private");
      assert.ok(error.stdout?.includes("error: device offline"));
      assert.equal(observer.failure()!.reason, "command_nonzero");
      assert.equal(JSON.stringify(observer.failure()).includes(secret), false);
    } finally { observer.dispose(); }
  }));
}

test("diagnostic text retention stops at 4KiB", async () => fixture(async (sdk, adb) => {
  const observer = observeAdbFailures(sdk);
  try {
    await fail(adb, ["shell", "uiautomator", "dump"], "afterlimit");
    assert.equal(observer.failure()!.reason, "command_nonzero", "A device-offline marker beyond the capture limit must not be retained");
  } finally { observer.dispose(); }
}));

test("disposal removes observers from children already in flight", async () => fixture(async (sdk, adb) => {
  const observer = observeAdbFailures(sdk);
  const pending = execute(adb, ["shell", "uiautomator", "dump"], { ...options("timeout"), timeout: 100 });
  await new Promise<void>(resolve => pending.child.once("spawn", resolve));
  observer.dispose();
  await assert.rejects(pending);
  assert.equal(observer.failure(), null);
}));
