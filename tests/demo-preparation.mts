import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { demoGatesForScope, evaluateDemoAcceptance } from "../lib/demo-acceptance";
import { DEMO_JOURNEY, prepareDemoManifest } from "../lib/demo-preparation";

const origin = "https://pilot.example.test", source = "a".repeat(40);
test("preparation records intent and leaves every actual evidence field unverified", () => {
  const m = prepareDemoManifest(origin, source);
  assert.equal(m.targetTrl, 6); assert.equal(m.scope, "full-section-17");
  assert.equal(m.deployedBuildSha, null); assert.equal(m.fixtureData, null); assert.equal(m.merchantAuthorised, null);
  assert.deepEqual(Object.keys(m.proofs), [...demoGatesForScope(m.scope)]);
  assert.ok(Object.values(m.proofs).every(p => p.status === "not-run" && p.sha256 === null && p.capturedAt === null));
  assert.ok(Object.values(m.journey).every(v => v === null));
  assert.equal(evaluateDemoAcceptance(m, {}).ok, false);
  assert.equal(DEMO_JOURNEY.length, 18);
  assert.deepEqual(m.deferredCapabilities, ["halal_certified_commerce"]);
  assert.equal(DEMO_JOURNEY[1], "Customer asks Noah for a mutton curry for eight");
});
test("reduced scope retains mandatory approval, refund, physical delivery and restore evidence", () => {
  const m = prepareDemoManifest(origin, source, "first-merchant-web");
  for (const id of ["pilot_scope_approval", "merchant_rejection_refund", "dispatch_delivery_exception", "backup_restore"]) assert.equal(m.proofs[id].status, "not-run");
  assert.deepEqual(m.channels, ["web"]); assert.equal(evaluateDemoAcceptance(m, {}).ok, false);
});
test("unsafe origins, unknown scopes and non-exact source identifiers fail before writing", () => {
  for (const bad of ["http://pilot.example.test", "https://nowww.co.za", "https://www.nowww.co.za", "https://nowww.co.za.", "https://www.nowww.co.za.", "https://secret:password@pilot.example.test", "https://pilot.example.test/path", "https://pilot.example.test?secret=1", "https://pilot.example.test#secret", "not a URL"]) assert.throws(() => prepareDemoManifest(bad, source));
  for (const bad of ["main", "a".repeat(39), "A".repeat(40), "a".repeat(41)]) assert.throws(() => prepareDemoManifest(origin, bad));
  assert.throws(() => prepareDemoManifest(origin, source, "web-only"));
});
const run = (args: string[]) => execFileSync(process.execPath, ["--import", "tsx", "scripts/prepare-demo.mts", ...args], { cwd: resolve("."), encoding: "utf8", stdio: "pipe" });
test("CLI creates private pending forms and refuses overwriting an existing capture", () => {
  const parent = mkdtempSync(join(tmpdir(), "nowww-demo-preparation-")), target = join(parent, "bundle");
  try {
    assert.match(run([target, origin, source]), /NOT RUN/);
    const file = join(target, "manifest.json"), original = readFileSync(file, "utf8");
    assert.equal(JSON.parse(original).deployedBuildSha, null);
    assert.equal(statSync(target).mode & 0o777, 0o700); assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.throws(() => run([target, origin, source])); assert.equal(readFileSync(file, "utf8"), original);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});
test("CLI rejects repository and symlink-alias destinations and keeps credential strings out of errors", () => {
  const parent = mkdtempSync(join(tmpdir(), "nowww-demo-alias-"));
  try {
    const alias = join(parent, "repository"); symlinkSync(realpathSync("."), alias, "dir");
    for (const target of [resolve("must-not-create-demo"), join(alias, "must-not-create-demo")]) assert.throws(() => run([target, origin, source]));
    try { run([join(parent, "bad"), "https://private-token:private-password@pilot.example.test", source]); assert.fail("invalid URL was accepted"); }
    catch (e) { const error = e as { stdout?: string; stderr?: string }; assert.doesNotMatch(String(error.stdout) + String(error.stderr), /private-token|private-password/); }
    assert.deepEqual(readdirSync(parent), ["repository"]);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});
