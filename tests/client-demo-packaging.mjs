import assert from "node:assert/strict";
import test from "node:test";
import { buildWalkthrough } from "../scripts/build-client-demo.mjs";

function fixtures() {
  const folders = {
    "onboarding-browser-evidence": { synthetic: true, failures: [], results: [] },
    "storefront-browser-evidence": { synthetic: true, liveProvidersVerified: false, expectedChecks: 8, complete: true, results: [] },
    "pilot-browser-evidence": { synthetic: true, liveProvidersVerified: false, expectedChecks: 17, complete: true, results: [] },
  };
  for (const role of ["customer", "merchant", "driver"]) for (const width of [390, 1280]) {
    folders["onboarding-browser-evidence"].results.push({ role, width, passed: true });
  }
  for (const width of [390, 1360]) for (const theme of ["light", "dark"]) {
    for (const merchant of ["vendor_freshstop_umkomaas", "vendor_foodlovers_proposal"]) {
      folders["storefront-browser-evidence"].results.push({ merchant, width, theme, passed: true });
    }
    for (const flow of ["merchant", "driver-ride", "driver-delivery", "ride"]) {
      folders["pilot-browser-evidence"].results.push({ flow, width, theme, passed: true });
    }
  }
  folders["pilot-browser-evidence"].results.push({ flow: "dashboard-poll-race", width: 390, theme: "light", passed: true });
  // Header-only test double. The real CI archive packaging check uses actual PNG bytes.
  const png = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a", "hex").copy(png);
  png.write("IHDR", 12);
  png.writeUInt32BE(390, 16);
  png.writeUInt32BE(900, 20);
  return {
    folders,
    input: {
      sourceSha: "a".repeat(40),
      runId: "1234",
      readReport: suite => folders[suite],
      readScreenshot: () => png,
    },
  };
}

test("client walkthrough embeds six fixture captures and has no network actions", () => {
  const html = buildWalkthrough(fixtures().input);
  assert.equal((html.match(/<img /g) || []).length, 6);
  assert.equal((html.match(/data:image\/png;base64,/g) || []).length, 6);
  assert.equal((html.match(/<main /g) || []).length, 1);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.doesNotMatch(html, /<script\b|https?:\/\//i);
  assert.match(html, /FreshStop ordering remains disabled/);
  assert.match(html, /Not an Ops console capture/);
  assert.match(html, /Onboarding 6\/6 · Storefront 8\/8 · Pilot roles 17\/17/);
});

test("client walkthrough refuses missing or untrusted evidence", () => {
  const { folders, input } = fixtures();
  assert.throws(() => buildWalkthrough({ ...input, sourceSha: "a" }), /full candidate Git commit/);
  assert.throws(() => buildWalkthrough({ ...input, runId: "nope" }), /exact GitHub Actions run/);
  assert.throws(() => buildWalkthrough({ ...input, readScreenshot: () => Buffer.alloc(40) }), /Invalid PNG signature/);
  folders["pilot-browser-evidence"].results[0].passed = false;
  assert.throws(() => buildWalkthrough(input), /failed case/);
  folders["pilot-browser-evidence"].results[0].passed = true;
  folders["pilot-browser-evidence"].synthetic = false;
  assert.throws(() => buildWalkthrough(input), /synthetic evidence/);
});

test("client walkthrough rejects a duplicate case despite matching total", () => {
  const { folders, input } = fixtures();
  const rows = folders["storefront-browser-evidence"].results;
  rows[0] = rows[1];
  assert.throws(() => buildWalkthrough(input), /exactly one passed case/);
});
