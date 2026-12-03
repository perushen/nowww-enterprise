#!/usr/bin/env node
/**
 * Package already captured CI fixtures into an offline client walkthrough.
 * No server, auth, live order, checkout, or provider traffic.
 */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const OVERVIEW = [
  ["storefront", "01", "FreshStop Umkomaas", "Customer · storefront", "storefront-browser-evidence", "vendor_freshstop_umkomaas-390-light.png", "FreshStop proposal storefront on a phone", "Show the scoped catalogue, aisle filtering and product detail. In this build the FreshStop proposal is browse-only; don't attempt checkout."],
  ["customer", "02", "Customer onboarding", "Customer · account setup", "onboarding-browser-evidence", "customer-390.png", "Customer account review with synthetic fixture data", "Show the customer review and correction screen. Registration and duplicate-contact recovery were intercepted; it does not create a real account."],
  ["merchant", "03", "Merchant preparation", "Merchant · catalogue and orders", "pilot-browser-evidence", "merchant-390-light.png", "Merchant dashboard shown with a synthetic store", "Point out the product editor and preparation flow. This is a separate synthetic merchant, not a verified FreshStop operator or a live sale."],
  ["delivery", "04", "General delivery", "General · synthetic delivery", "pilot-browser-evidence", "driver-delivery-390-light.png", "General dashboard after a synthetic delivery flow", "Explain accepting a delivery, collection and handover proof. The fixture transitions do not assign, contact or pay a real General."],
  ["ride", "05", "Ride request", "Customer · synthetic quote", "pilot-browser-evidence", "ride-390-light.png", "Customer ride request captured during synthetic checkout recovery", "Show pickup, destination, tier and fare review. The fixture intentionally fails checkout safely and verifies retry; no passenger ride or charge was created."],
  ["ride-general", "06", "General ride", "General · synthetic handover", "pilot-browser-evidence", "driver-ride-390-light.png", "General dashboard after synthetic ride verification", "Explain the General's independent pickup and completion flow. Do not describe it as the same transaction as the rider screenshot."],
];

const suites = [
  ["onboarding-browser-evidence", "Onboarding", 6],
  ["storefront-browser-evidence", "Storefront", 8],
  ["pilot-browser-evidence", "Pilot roles", 17],
];

const safe = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function fixtureReport(report, suite, expected) {
  assert.ok(report?.synthetic === true, suite + " must explicitly identify synthetic evidence");
  assert.notEqual(report.liveProvidersVerified, true, suite + " cannot claim provider verification");
  assert.ok(Array.isArray(report.results), suite + " must contain results");
  assert.equal(report.results.length, expected, suite + " has an incomplete case list");
  assert.ok(report.results.every(row => row.passed === true), suite + " contains a failed case");
  if (suite === "onboarding-browser-evidence") {
    assert.deepEqual(report.failures, [], suite + " contains failed onboarding cases");
    for (const role of ["customer", "merchant", "driver"]) {
      for (const width of [390, 1280]) count(report, { role, width });
    }
  } else {
    assert.equal(report.complete, true, suite + " is incomplete");
    assert.equal(report.expectedChecks, expected, suite + " has an unexpected declared count");
    assert.equal(report.liveProvidersVerified, false, suite + " lacks a simulation-only label");
    for (const width of [390, 1360]) for (const theme of ["light", "dark"]) {
      if (suite === "storefront-browser-evidence") {
        for (const merchant of ["vendor_freshstop_umkomaas", "vendor_foodlovers_proposal"]) count(report, { merchant, width, theme });
      } else {
        for (const flow of ["merchant", "driver-ride", "driver-delivery", "ride"]) count(report, { flow, width, theme });
      }
    }
    if (suite === "pilot-browser-evidence") count(report, { flow: "dashboard-poll-race", width: 390, theme: "light" });
  }
}

function count(report, shape) {
  assert.equal(report.results.filter(row => Object.entries(shape).every(([key, value]) => row[key] === value)).length, 1,
    "Expected exactly one passed case: " + JSON.stringify(shape));
}

function embeddedPng(buffer, name) {
  assert.ok(Buffer.isBuffer(buffer) && buffer.length >= 33 && buffer.length <= 8_000_000, "Missing or invalid-size PNG: " + name);
  assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "Invalid PNG signature: " + name);
  assert.equal(buffer.subarray(12, 16).toString("ascii"), "IHDR", "Missing PNG dimensions: " + name);
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  assert.ok(width === 390 && height >= 800 && height <= 12_000, "Unexpected screenshot dimensions: " + name);
  return { src: "data:image/png;base64," + buffer.toString("base64"), width, height };
}

export function buildWalkthrough({ sourceSha, runId, readReport, readScreenshot }) {
  assert.match(sourceSha, /^[a-f0-9]{40}$/, "Provide the full candidate Git commit");
  assert.match(runId, /^[1-9][0-9]{0,17}$/, "Provide the exact GitHub Actions run number");
  for (const [suite, , expected] of suites) fixtureReport(readReport(suite), suite, expected);

  const nav = OVERVIEW.map(([id, num, title]) => '<a href="#' + id + '">' + num + ' ' + safe(title) + '</a>').join("");
  const stages = OVERVIEW.map(([id, num, title, role, suite, name, alt, text]) => {
    const { src, width, height } = embeddedPng(readScreenshot(suite, name), name);
    return '<section class="stage" id="' + id + '"><div class="story"><p class="kicker">' + num + ' / ' + safe(role) + '</p><h2>' +
      safe(title) + '</h2><p>' + safe(text) + '</p><span class="pill">Recorded fixture</span></div><figure><img width="' + width +
      '" height="' + height + '" alt="' + safe(alt) + '" loading="lazy" src="' + src + '"><figcaption>Synthetic browser capture · ' +
      safe(suite) + '</figcaption></figure></section>';
  }).join("\n");
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; connect-src \'none\'; form-action \'none\'; base-uri \'none\'"><title>NOWWW | Client walkthrough</title><style>' +
    '*,*::before,*::after{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#f6f7f9;color:#162126;font:16px/1.58 system-ui,sans-serif}main,.wrap{max-width:1050px;margin:auto;padding:0 clamp(16px,4vw,54px)}a{color:#08645d;text-underline-offset:.2em}a:focus-visible{outline:3px solid #08645d;outline-offset:4px}.skip{position:absolute;left:12px;top:-120px;background:white;padding:10px}.skip:focus{top:12px}.mast{background:#14272b;color:#fff;border-bottom:6px solid #2ec3ad;padding:2.3rem 0 1.7rem}.kicker{color:#176158;font-size:.78rem;font-weight:800;letter-spacing:.11em;text-transform:uppercase}.mast .kicker{color:#9de8dc}.mast p{max-width:58ch}.mast h1{font-size:clamp(2.2rem,6vw,4.7rem);line-height:1.03;letter-spacing:-.045em;margin:.35em 0}.mast .pill{background:#e7f6f2}.pill{display:inline-block;border-radius:99px;background:#dcf3ed;color:#154d47;padding:.25rem .65rem;font-size:.78rem;font-weight:780}.warning{padding:1rem 1.2rem;background:#fff3d1;border-left:5px solid #925b10;margin:1.5rem 0}.nav{display:flex;gap:.6rem;flex-wrap:wrap;margin:1rem 0 2rem}.nav a{background:white;border:1px solid #c8d7d5;border-radius:60px;padding:.48rem .8rem;text-decoration:none}.nav a:hover{text-decoration:underline}.stage{border-top:1px solid #cbd8d8;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,390px);align-items:start;gap:2.4rem;padding:2rem 0;scroll-margin:1rem}.stage h2,.ops h2{line-height:1.13;letter-spacing:-.025em;font-size:clamp(1.55rem,3.6vw,2.65rem);margin:.35em 0}.story p:not(.kicker){max-width:48ch}.stage figure{margin:0;background:#fff;border:1px solid #cbd8d8;border-radius:14px;padding:8px;overflow:hidden}.stage img{max-width:100%;width:100%;height:auto;display:block;border-radius:7px}.stage figcaption{font-size:.78rem;color:#46565b;padding:.7rem .2rem}.ops{border:1px solid #bbcecd;background:#eff6f5;border-radius:15px;padding:1.2rem;margin:1.5rem 0}.ops li{margin:.4rem 0}footer{padding:1rem 0 3rem;color:#385055;overflow-wrap:anywhere}code{font-size:.9em}small{font-size:.85rem}@media(max-width:690px){.stage{grid-template-columns:1fr;gap:.9rem}.stage figure{max-width:390px}.nav a{font-size:.88rem}}@media print{.nav,.skip{display:none}.stage{break-before:page;grid-template-columns:1fr 1fr}.stage img{width:auto;max-height:20cm}.mast{color:#14272b;background:#fff}.mast .kicker{color:#176158}}' +
    '</style></head><body><a class="skip" href="#walkthrough">Skip to walkthrough</a><header class="mast"><div class="wrap"><div class="kicker">NOWWW · Umkomaas</div><h1>Client walkthrough</h1><p>Six steps through the FreshStop proposal, onboarding, fulfilment and rides. Use this offline copy if the meeting connection or rehearsal environment is unavailable.</p><span class="pill">Recorded simulation only</span></div></header><main id="walkthrough"><aside class="warning"><strong>Keep this frame:</strong> these are fixed captures of separate synthetic scenarios. FreshStop ordering remains disabled. No live providers, customer data, paid transactions, passenger trips or staffed acceptance are demonstrated.</aside><nav class="nav" aria-label="Walkthrough chapters">' +
    nav + '<a href="#ops">07 Ops and escalation</a><a href="#evidence">Evidence</a></nav>' + stages +
    '<section class="ops" id="ops"><p class="kicker">07 / Operations</p><h2>What Ops checks next</h2><ul><li>Confirm approved participants, verified catalogue, pickup point and the operating window before opening a staffed rehearsal.</li><li>Trace the expected customer, merchant and General states; use the incident and reconciliation checklist if they diverge.</li><li>Show the release ledger to explain what is blocked: provider checkout and real settlement, compliant live rides, verified handsets, and staffed acceptance.</li></ul><p><strong>Not an Ops console capture:</strong> these are presenter prompts, not verified Admin UI or a live dispatch feed.</p></section><footer id="evidence"><p><strong>Evidence recorded:</strong> ' +
    suites.map(([, label, expected]) => safe(label) + " " + expected + "/" + expected).join(" · ") +
    '</p><p>Candidate <code>' + sourceSha + '</code> · Actions run <code>' + runId + '</code></p><p><small>This page does not store credentials, poll providers, create orders or navigate to production. The provenance identifiers are supplied by the operator and should match the downloaded archive.</small></p><a href="#walkthrough">Back to walkthrough</a></footer></main></body></html>\n';
}

function readSmall(path, maximum) {
  const st = lstatSync(path);
  assert.ok(st.isFile() && st.size <= maximum, "Expected a bounded regular file: " + path);
  return readFileSync(path);
}

function main() {
  const [assets, sourceSha, runId, output = "coverage/client-demo/NOWWW-client-walkthrough.html", ...extra] = process.argv.slice(2);
  assert.ok(assets && sourceSha && runId && !extra.length, "Usage: node scripts/build-client-demo.mjs <extracted-evidence-root> <40-char-commit> <run-id> [output.html]");
  const from = (suite, name) => resolve(assets, suite, name);
  const html = buildWalkthrough({
    sourceSha, runId,
    readReport: suite => JSON.parse(readSmall(from(suite, "report.json"), 128_000)),
    readScreenshot: (suite, name) => readSmall(from(suite, name), 8_000_000),
  });
  if (output === "-") process.stdout.write(html);
  else {
    assert.match(output, /\.html$/i, "Output must end in .html");
    mkdirSync(dirname(resolve(output)), { recursive: true });
    writeFileSync(output, html, "utf8");
    console.log("Offline synthetic walkthrough written to " + resolve(output));
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
