import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function iosPilotEvidence({ sourceCommit, runId, runAttempt, archiveSha256, checksumFile, screenshotSha256 }) {
  assert.match(sourceCommit ?? "", /^[a-f0-9]{40}$/, "Require the exact GitHub build commit");
  assert.match(runId ?? "", /^[1-9][0-9]*$/, "Require an Actions run identifier");
  assert.match(runAttempt ?? "", /^[1-9][0-9]*$/, "Require an Actions run attempt");
  assert.match(archiveSha256, /^[a-f0-9]{64}$/);
  assert.match(screenshotSha256, /^[a-f0-9]{64}$/);
  assert.equal(checksumFile.trimEnd(), archiveSha256 + "  nowww-simulator.app.zip", "Archive does not match SHA256SUMS");
  return {
    sourceCommit, runId, runAttempt,
    platform: "ios-simulator",
    bundleId: "co.za.nowww.app",
    archive: { file: "nowww-simulator.app.zip", sha256: archiveSha256 },
    launchScreenshot: { file: "launch.png", sha256: screenshotSha256 },
    simulatorInstallAndLaunchVerified: true,
    physicalDeviceVerified: false,
    testFlightVerified: false,
    appStoreVerified: false,
    signedInJourneysVerified: false,
  };
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

// Run only after the simulator install and process-liveness checks succeeded.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  assert.ok(dir, "Specify the iOS simulator artifact directory");
  const [archiveSha256, checksumFile, screenshotSha256] = await Promise.all([
    sha256(path.join(dir, "nowww-simulator.app.zip")),
    readFile(path.join(dir, "SHA256SUMS"), "utf8"),
    sha256(path.join(dir, "launch.png")),
  ]);
  const evidence = iosPilotEvidence({
    sourceCommit: process.env.GITHUB_SHA,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    archiveSha256, checksumFile, screenshotSha256,
  });
  await writeFile(path.join(dir, "build-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
}
