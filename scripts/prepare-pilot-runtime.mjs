import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const output = process.env.NOWWW_PILOT_ARTIFACT_DIR;
assert.ok(output);
const evidence = JSON.parse(await readFile(path.join(output, "build-evidence.json"), "utf8"));
assert.equal(evidence.packageId, "co.za.nowww.app.pilot");
assert.equal(evidence.signed, true);
assert.match(evidence.sourceCommit, /^[a-f0-9]{40}$/);
assert.match(evidence.sha256, /^[a-f0-9]{64}$/);
const checksum = createHash("sha256").update(await readFile(path.join(output, "nowww-pilot.apk"))).digest("hex");
assert.equal(checksum, evidence.sha256);
assert.equal((await readFile(path.join(output, "SHA256SUMS"), "utf8")).trim(), `${checksum}  nowww-pilot.apk`);
console.log(`::notice title=Android pilot checksum::sha256=${checksum} source=${evidence.sourceCommit}`);
// Fetch a commit object, never switch/reset the checkout. Its unchanged runtime
// assertions verify that binary's own source, not a newer application's tests.
execFileSync("git", ["fetch", "--no-tags", "origin", evidence.sourceCommit, "--depth=1"], { stdio: "ignore" });
const source = execFileSync("git", ["show", `${evidence.sourceCommit}:mobile/scripts/verify-pilot-emulator.mjs`], { encoding: "utf8" });
await mkdir("coverage/pilot-runtime-source", { recursive: true });
// Export diagnostic state without changing any of the archived assertions.
const diagnostic = source.includes("export function runtimePhase(")
  ? "" : '\nexport function runtimePhase() { return typeof stage === "undefined" ? "legacy" : stage; }\n';
await writeFile("coverage/pilot-runtime-source/verify-pilot-emulator.mjs", source + diagnostic);
console.log(`::notice title=Reused Android pilot::APK checksum verified; runtime assertions loaded from exact source ${evidence.sourceCommit}`);
