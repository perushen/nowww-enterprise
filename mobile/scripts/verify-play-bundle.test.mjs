import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPlayBundle } from "./verify-play-bundle.mjs";

const pin = "aB:".repeat(31) + "aB";
const fakeJava = ({ pkg="co.za.nowww.app", target="36", version="3", failAt } = {}) => (args) => {
  const xpath = args.at(-1);
  if (args.includes("validate")) {
    if (failAt === "validate") throw new Error("PRIVATE_TOOL_OUTPUT");
  } else if (xpath === "--xpath=/manifest/@package") return pkg;
  else if (xpath === "--xpath=/manifest/uses-sdk/@android:targetSdkVersion") return target;
  else if (xpath === "--xpath=/manifest/@android:versionCode") return version;
  else {
    assert.equal(xpath, "ab".repeat(32));
    if (failAt === "sign") throw new Error("PRIVATE_TOOL_OUTPUT");
  }
};

async function usingBundle(body) {
  const dir = await mkdtemp(join(tmpdir(), "nowww-play-bundle-"));
  try {
    const path = join(dir, "build.aab");
    await writeFile(path, "fixture");
    return await body(path);
  } finally { await rm(dir, { recursive:true, force:true }); }
}

test("reports package, target, normalized upload cert, and digest without claim of acceptance", () => usingBundle(async path => {
  const result = await verifyPlayBundle(path, "trusted-bundletool.jar", pin, { java: fakeJava() });
  assert.equal(result.file, "build.aab");
  assert.equal(result.targetSdk, 36);
  assert.equal(result.packageId, "co.za.nowww.app");
  assert.equal(result.versionCode, 3);
  assert.equal(result.uploadCertificateSha256, "ab".repeat(32));
  assert.equal(result.sha256, "f16d05ec6b29248d2c61adb1e9263f78e4f7bace1b955014a2d17872cfe4064d");
  assert.equal(result.playConsoleAccepted, false);
  assert.equal(result.deviceVerified, false);
}));
test("rejects legacy pilot APK and missing reviewed pinned fingerprint before tools", async () => {
  await assert.rejects(verifyPlayBundle("nowww-pilot.apk", "tool.jar", pin), /\.aab/);
  await assert.rejects(verifyPlayBundle("build.aab", "tool.jar"), /certificate SHA-256/);
});
test("blocks wrong package, nonnumeric or stale target and invalid version", () => usingBundle(async path => {
  for (const [fixture, error] of [
    [{pkg:"co.za.nowww.app.pilot"},/Wrong Android package/],
    [{target:"35"},/API 36/], [{target:"36r1"},/API 36/],
    [{version:"0"},/version code/], [{version:"2100000001"},/version code/],
  ]) {
    await assert.rejects(verifyPlayBundle(path, "tool.jar", pin, { java: fakeJava(fixture) }), error);
  }
}));
test("validation and signature failures cannot leak tool output", () => usingBundle(async path => {
  for (const failAt of ["validate","sign"]) {
    await assert.rejects(verifyPlayBundle(path, "tool.jar", pin, { java: fakeJava({failAt}) }), error => !/PRIVATE_TOOL_OUTPUT/.test(error.message));
  }
}));
