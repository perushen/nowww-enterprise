import assert from "node:assert/strict";
import test from "node:test";
import { iosPilotEvidence } from "../scripts/record-ios-pilot-evidence.mjs";

const input = {
  sourceCommit: "a".repeat(40),
  runId: "47182636327",
  runAttempt: "1",
  archiveSha256: "b".repeat(64),
  checksumFile: "b".repeat(64) + "  nowww-simulator.app.zip\n",
  screenshotSha256: "c".repeat(64),
};

test("retained iOS artifact scopes evidence to exact commit, attempt, and simulator", () => {
  const result = iosPilotEvidence(input);
  assert.equal(result.sourceCommit, input.sourceCommit);
  assert.equal(result.runAttempt, input.runAttempt);
  assert.equal(result.archive.sha256, input.archiveSha256);
  assert.equal(result.launchScreenshot.sha256, input.screenshotSha256);
  assert.equal(result.simulatorInstallAndLaunchVerified, true);
  assert.equal(result.physicalDeviceVerified, false);
  assert.equal(result.testFlightVerified, false);
  assert.equal(result.appStoreVerified, false);
  assert.equal(result.signedInJourneysVerified, false);
});

test("reject a short SHA, missing run, or mismatched detached archive", () => {
  assert.throws(() => iosPilotEvidence({ ...input, sourceCommit: "a447310" }), /exact GitHub build commit/);
  assert.throws(() => iosPilotEvidence({ ...input, runId: "" }), /Actions run identifier/);
  assert.throws(() => iosPilotEvidence({ ...input, runAttempt: "" }), /Actions run attempt/);
  assert.throws(() => iosPilotEvidence({ ...input, archiveSha256: "e".repeat(64) }), /does not match SHA256SUMS/);
});
