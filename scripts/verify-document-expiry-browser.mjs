import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Real applicant, operator and General components + the actual Zustand store.
// Only Next navigation/image and Supabase upload transport are controlled here.
// HTTP, identity and file storage are synthetic; PostgreSQL, real authentication,
// hosted private storage, provider integrations and physical devices are NOT proved.
const fixtures = await launchFixtures("document-expiry-browser");
const results = [];
const protectedRouteFacts = [];
const artifactManifest = {};
const root = fileURLToPath(new URL("../", import.meta.url));
const paths = ["components/onboarding/document-upload.tsx", "components/admin/application-documents.tsx", "app/driver/documents/page.tsx", "app/driver/page.tsx", "app/admin/approvals/page.tsx", "lib/document-expiry-contract.ts", "lib/store.ts", "scripts/verify-document-expiry-browser.mjs"];
const sourceManifest = Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const compiled = await build({
  stdin: { resolveDir: root, sourcefile: "document-expiry-fixture.tsx", loader: "tsx", contents: `
    import React from 'react';import{createRoot}from'react-dom/client';
    import Documents from './app/driver/documents/page';import Driver from './app/driver/page';import Approvals from './app/admin/approvals/page';
    import {ThemeProvider} from './components/theme/theme-provider';import{useSession}from './lib/store';
    const mode=new URLSearchParams(location.search).get('mode');const role=mode==='admin'?'ADMIN':'DRIVER';
    window.fixture={storageWrites:[],navigate:id=>{const u=new URL(location.href);u.searchParams.set('driverId',id);u.hash='driver-'+id;history.pushState(null,'',u);window.dispatchEvent(new PopStateEvent('popstate'))},account:(id)=>useSession.getState().setProfile({userId:id,role,name:id,email:id+'@example.test',city:'Umkomaas'})};
    window.fixture.account('synthetic-a');
    createRoot(document.getElementById('fixture-root')).render(<ThemeProvider>{mode==='admin'?<main id="main-content" className="mx-auto max-w-5xl p-4"><Approvals/></main>:mode==='driver'?<Driver/>:<Documents/>}</ThemeProvider>);` },
  bundle: true, write: false, platform: "browser", format: "iife", outfile: `${fixtures.output}/fixture.js`, jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "controlled-navigation-and-file-transport", setup(builder) {
    builder.onResolve({ filter: /^(next\/navigation|next\/link|next\/image|@\/lib\/supabase\/client)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "jsx", resolveDir: root, contents:
      args.path === "next/navigation" ? `import{useSyncExternalStore}from'react';const router={push:href=>window.fixture.lastNavigation=href,replace:href=>window.fixture.lastNavigation=href};const subscribe=notify=>{window.addEventListener('popstate',notify);return()=>window.removeEventListener('popstate',notify)};export function useRouter(){return router}export function usePathname(){return '/driver'}export function useSearchParams(){return new URLSearchParams(useSyncExternalStore(subscribe,()=>location.search,()=>''))}` :
      args.path === "next/link" ? `import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>}` :
      args.path === "next/image" ? `import React from'react';export default function Image({priority,...props}){return<img {...props}/>}` :
      `export function isSupabaseConfigured(){return true}export function createClient(){return{auth:{getSession:async()=>({data:{session:{access_token:'synthetic-not-a-real-token'}}}),signOut:async()=>{}},storage:{from:bucket=>({upload:async(path,file,options)=>{window.fixture.storageWrites.push({bucket,path,name:file.name,type:options.contentType});return{error:null}}})}}}`
    }));
  } }],
});
const javascript = compiled.outputFiles.find(file => file.path.endsWith(".js")).text;
const bundledCss = compiled.outputFiles.find(file => file.path.endsWith(".css"))?.text || "";
let globalStyles;
async function open(mode, width, theme) {
  const fixture = await fixtureContext(fixtures.browser, width, theme);
  const { page } = fixture;
  if (!globalStyles) {
    const response = await page.request.get(new URL("/agent", base).href);assert.equal(response.status(), 200);
    globalStyles = [...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join("");
    assert.ok(globalStyles, "Use actual production theme CSS");
  }
  await page.route("**/__document-expiry.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await page.route("**/__document-expiry?*", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${globalStyles}<style>${bundledCss}</style></head><body><div id="fixture-root"></div><script src="/__document-expiry.js"></script></body></html>` }));
  return { ...fixture, go: (suffix = "") => page.goto(new URL(`/__document-expiry?mode=${mode}${suffix}`, base).href) };
}
const summary = (state = "PENDING", allowed = false) => ({ state, canReceiveNewJobs: allowed, reason: state === "CURRENT" ? "Operator-checked documents are current." : state === "EXPIRED" ? "A required document has expired. Replace it before accepting new jobs." : state === "REJECTED" ? "A required document review was rejected. Upload a replacement." : "Document expiry has not yet been checked. Ask an operator to review your documents.", documents: [], nextExpiryDate: state === "CURRENT" ? "2027-05-31" : null, verificationRequired: true });
const checklist = (owner, uploaded = false) => ({ checklist: [
  { id: "license", label: "Valid driving licence", required: true, uploaded, uploadedAt: uploaded ? "2026-10-18T12:00:00Z" : null, originalName: uploaded ? `${owner}-licence.pdf` : null, linkIssuedAt: null, declaredExpiryDate: null, verifiedExpiryDate: null, expiryDecision: null },
  { id: "registration", label: "Vehicle registration (disc)", required: true, uploaded: false, uploadedAt: null, originalName: null, linkIssuedAt: null },
], outstanding: uploaded ? ["Vehicle registration (disc)"] : ["Valid driving licence", "Vehicle registration (disc)"], accept: ["application/pdf"], maxBytes: 10 * 1024 * 1024, bucket: "synthetic-private-documents", documentExpiry: summary() });
const document = (version = 0) => ({ id: "synthetic-document", kind: "license", label: "Valid driving licence", contentType: "application/pdf", sizeBytes: 2048, originalName: "synthetic-private-licence.pdf", uploadedAt: "2026-10-18T12:00:00Z", url: "/__synthetic-private-file", expiresInSeconds: 120, previouslyIssuedAt: null, declaredExpiryDate: "2027-05-31T00:00:00.000Z", verifiedExpiryDate: null, expiryDecision: null, expiryReviewedAt: null, expiryReviewVersion: version });
const uploads = { items: [{ id: "license", label: "Valid driving licence", required: true, uploaded: true, uploadedAt: "2026-10-18T12:00:00Z" }], missingRequired: [], requiredUploaded: 1, requiredTotal: 1 };
const driverApproval = { id: "synthetic-target", vehicle: "Synthetic sedan", rideProduct: "go", status: "OFFLINE", approvalStatus: "APPROVED", approvalNote: null, approvalUpdatedAt: "2026-10-18T12:00:00Z", locationUpdatedAt: null, plate: "SYN123", user: { name: "Synthetic target General", email: "general@example.test", phone: "" }, declarations: { items: [], missingRequired: [], safetyAccepted: true, city: "Umkomaas" }, uploads, documentExpiry: summary() };
async function applicantFlow(width, theme) {
  const fixture = await open("applicant", width, theme); const { page, context, errors } = fixture;
  const records = []; let uploaded = false;
  try {
    await page.route("**/api/onboarding/documents", route => { if (route.request().method() === "POST") { records.push(route.request().postDataJSON()); uploaded = true; return json(route, { ok: true }); } return json(route, checklist("synthetic-a", uploaded)); });
    await page.route("**/api/onboarding/documents/target", route => json(route, { bucket: "synthetic-private-documents", storagePath: "synthetic-owner/license/synthetic.pdf" }));
    await fixture.go();await page.getByText("Document expiry: awaiting review", { exact: true }).waitFor();
    const date = page.getByLabel("Printed expiry date for your next upload (optional)", { exact: true }).first();
    assert.equal(await date.inputValue(), "", "No automatic expiry declaration");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "synthetic-licence.pdf", mimeType: "application/pdf", buffer: Buffer.from("synthetic-fixture-only") });
    await page.getByText("Expiry has not been checked by an operator.", { exact: true }).waitFor();
    assert.equal(records.length, 1);assert.equal(Object.hasOwn(records[0], "declaredExpiryDate"), false, "Unknown printed date remains absent");
    await date.fill("2027-05-31");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "synthetic-replacement.pdf", mimeType: "application/pdf", buffer: Buffer.from("synthetic-fixture-only") });
    await page.waitForFunction(() => window.fixture.storageWrites.length === 2 && !document.querySelector('input[type="file"]').disabled);
    assert.equal(records.length, 2);assert.equal(records[1].declaredExpiryDate, "2027-05-31");
    assert.equal(await page.getByText("Document expiry: current", { exact: true }).count(), 0, "Applicant date never self-verifies");
    await checkThemeLayout(page, theme);await screenshot(page, `${fixtures.output}/applicant-${width}-${theme}.png`);assert.deepEqual(errors, []);
    results.push({ test: "optional unknown date, replacement declaration and no self-verification", width, theme, passed: true, storage: "controlled in-browser Supabase transport" });
  } finally { await context.close(); }
}
async function adminFlow(width, theme) {
  const fixture = await open("admin", width, theme); const { page, context, errors } = fixture;
  let reads = 0; const writes = []; let version = 0; let rejectConflict = true;
  try {
    await page.route("**/api/admin/document-access", route => json(route, { ready: true }));
    await page.route("**/api/admin/approvals?*", route => { const url = new URL(route.request().url()); assert.equal(url.searchParams.get("driverId"), "synthetic-target"); return json(route, { merchants: [], drivers: [driverApproval], pending: { drivers: 0, merchants: 0 } }); });
    await page.route("**/api/admin/approvals/documents*", route => {
      if (route.request().method() === "GET") { reads++; return json(route, { documents: [document(version)], notice: "Private files have not been checked against an external register." }); }
      const body = route.request().postDataJSON();writes.push(body);
      if (rejectConflict) { rejectConflict = false;version++;return json(route, { error: "Synthetic concurrent review" }, 409); }
      return json(route, { ok: true, documentExpiry: summary("CURRENT", true), expiryReviewVersion: ++version });
    });
    await fixture.go("&driverId=synthetic-target#driver-synthetic-target");await page.getByRole("heading", { name: "Synthetic target General", exact: true }).waitFor();
    assert.equal(reads, 0, "Private links are never fetched with the approval queue");assert.equal(writes.length, 0);
    await page.getByRole("button", { name: "Open", exact: true }).click();await page.getByRole("link", { name: /View Valid driving licence/ }).waitFor();
    assert.equal(reads, 1);assert.equal(writes.length, 0, "Issuing a private link does not verify expiry");
    const verify = page.getByRole("button", { name: "Verify expiry", exact: true });
    await verify.click();await page.getByText("Give a review reason of at least 10 characters.", { exact: true }).waitFor();assert.equal(writes.length, 0);
    const reason = page.getByLabel("Review reason for Valid driving licence", { exact: true });
    const date = page.getByLabel("Expiry date checked on Valid driving licence", { exact: true });
    await reason.fill("Printed licence date is legible and checked.");await verify.click();await page.getByText("Enter the expiry date you checked on the document.", { exact: true }).waitFor();assert.equal(writes.length, 0);
    await date.fill("2027-05-31");await verify.click();
    await page.getByText("This document changed during review. Fresh details have been loaded. Open the file and review it again.", { exact: true }).waitFor();
    assert.equal(reads, 2);assert.equal(writes.length, 1);assert.equal(writes[0].expectedVersion, 0);assert.equal(await date.inputValue(), "");assert.equal(await reason.inputValue(), "");
    await reason.fill("Checked the fresh file and its printed expiry date.");await date.fill("2027-05-31");
    const verified = page.waitForResponse(response => response.url().includes('/api/admin/approvals/documents') && response.request().method() === 'POST' && response.status() === 200);
    await verify.click();await verified;
    // The old panel says Refresh links. Open appears only after the authoritative
    // queue refresh retires and replaces that panel.
    await page.getByRole("button", { name: "Open", exact: true }).waitFor();
    assert.equal(writes.length, 2);assert.equal(writes[1].expectedVersion, 1);assert.equal(writes[1].decision, "VERIFIED");assert.equal(writes[1].expiryDate, "2027-05-31");
    await page.getByRole("button", { name: "Open", exact: true }).click();await verify.waitFor();
    await reason.fill("The printed expiry date is not readable on this copy.");
    const rejected = page.waitForResponse(response => response.url().includes('/api/admin/approvals/documents') && response.request().method() === 'POST' && response.status() === 200);
    await page.getByRole("button", { name: "Reject expiry review", exact: true }).click();await rejected;
    await page.getByRole("button", { name: "Open", exact: true }).waitFor();
    assert.equal(writes.length, 3);assert.equal(writes[2].decision, "REJECTED");assert.equal(Object.hasOwn(writes[2], "expiryDate"), false);
    await page.getByRole("button", { name: "Open", exact: true }).click();await verify.waitFor();
    await checkThemeLayout(page, theme);await screenshot(page, `${fixtures.output}/operator-${width}-${theme}.png`);assert.deepEqual(errors, []);
    results.push({ test: "targeted approved driver; private links on demand; explicit review validation; stale conflict refresh; verify/reject", width, theme, passed: true, writes: writes.length });
  } finally { await context.close(); }
}
async function driverFlow(width, theme) {
  const fixture = await open("driver", width, theme); const { page, context, errors } = fixture;
  let state = "EXPIRED";let unknown = false;let onTrip = false; const actions = [];
  const job = { id: "synthetic-current-trip", type: "RIDE", status: "IN_PROGRESS", total: 95, earnCents: 7600, pickup: { address: "Synthetic pickup", lat: -30.2, lng: 30.8 }, dropoff: { address: "Synthetic destination", lat: -30.21, lng: 30.81 }, user: { name: "Synthetic passenger", phone: "" } };
  try {
    await page.route("**/api/drivers/me", route => { if (route.request().method() === "PATCH") { actions.push(route.request().postDataJSON());return json(route, { ok: true }); } return json(route, { driver: { id: "synthetic-driver", status: onTrip ? "BUSY" : "OFFLINE", approvalStatus: "APPROVED", vehicle: "Synthetic sedan", bookings: onTrip ? [job] : [] }, ...(!unknown ? { documentExpiry: summary(state) } : {}) }); });
    await page.route("**/api/drivers/jobs", route => json(route, { jobs: [] }));await page.route("**/api/drivers/earnings", route => json(route, { earnings: null }));await page.route("**/api/drivers/payouts", route => json(route, { balance: { owedCents: 0, unsettledCents: 0, inFlightCents: 0, readyCents: 0, paidCents: 0, currency: "ZAR" }, recent: [] }));
    await fixture.go();await page.getByText("Documents: expired", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Go online", exact: true }).isDisabled(), true);
    await checkThemeLayout(page, theme);await screenshot(page, `${fixtures.output}/driver-expired-${width}-${theme}.png`);
    await page.getByRole("button", { name: "Go offline", exact: true }).click();await page.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Go offline').disabled);assert.deepEqual(actions, [{ status: "OFFLINE" }]);
    state = "REJECTED";onTrip = true;await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));await page.getByText("Documents: review rejected", { exact: true }).waitFor();assert.equal(await page.getByRole("button", { name: "Go online", exact: true }).isDisabled(), true);
    for (const label of ["I'm outside", "Message customer", "Report incident"]) assert.equal(await page.getByRole("button", { name: label, exact: true }).isEnabled(), true, "Current trip action remains available");
    await page.getByRole("link", { name: "Problem? Contact support", exact: true }).waitFor();
    unknown = true;await page.getByText("Documents: validity unknown", { exact: true }).waitFor();assert.equal(await page.getByRole("button", { name: "Go online", exact: true }).isDisabled(), true);
    await checkThemeLayout(page, theme);await screenshot(page, `${fixtures.output}/driver-unknown-${width}-${theme}.png`);assert.deepEqual(errors, []);
    results.push({ test: "expired/rejected/unknown validity blocks new availability; offline, active-trip and support controls remain usable", width, theme, passed: true });
  } finally { await context.close(); }
}
async function accountSwitchFlow(theme) {
  const fixture = await open("applicant", 390, theme);const { page, context, errors } = fixture;let release;
  try {
    await page.route("**/api/onboarding/documents", async route => { const owner = route.request().headers()["x-nowww-user-id"];if (owner === "synthetic-b") await new Promise(resolve => { release = resolve; });return json(route, checklist(owner, true)).catch(() => {}); });
    await fixture.go();await page.getByText(/synthetic-a-licence.pdf/).waitFor();await page.evaluate(() => window.fixture.account("synthetic-b"));
    await page.getByText(/synthetic-a-licence.pdf/).waitFor({ state: "detached" });
    for (let i = 0; !release && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));assert.ok(release);
    await page.evaluate(() => window.fixture.account("synthetic-c"));await page.getByText(/synthetic-c-licence.pdf/).waitFor();release();release = undefined;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));assert.equal(await page.getByText(/synthetic-[ab]-licence.pdf/).count(), 0);assert.deepEqual(errors, []);
    results.push({ test: "account switching retires private document facts and ignores delayed previous-owner response", theme, passed: true });
  } finally { release?.();await context.close(); }
}
async function operatorAccountSwitchFlow(theme) {
  const fixture = await open("admin", 390, theme);const { page, context, errors } = fixture;let release;
  try {
    await page.route("**/api/admin/document-access", route => json(route, { ready: true }));
    await page.route("**/api/admin/approvals?*", route => json(route, { merchants: [], drivers: [driverApproval], pending: { merchants: 0, drivers: 0 } }));
    await page.route("**/api/admin/approvals/documents*", async route => {
      const owner = route.request().headers()["x-nowww-user-id"];
      if (owner === "synthetic-b") await new Promise(resolve => { release = resolve; });
      return json(route, { documents: [{ ...document(), originalName: `${owner} operator-private.pdf` }], notice: "Synthetic private file" }).catch(() => {});
    });
    await fixture.go("&driverId=synthetic-target");await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByText("synthetic-a operator-private.pdf", { exact: true }).waitFor();
    await page.evaluate(() => window.fixture.account("synthetic-b"));
    await page.getByText("synthetic-a operator-private.pdf", { exact: true }).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Open", exact: true }).click();
    for (let i = 0; !release && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));assert.ok(release);
    await page.evaluate(() => window.fixture.account("synthetic-c"));
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByText("synthetic-c operator-private.pdf", { exact: true }).waitFor();release();release = undefined;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText(/synthetic-[ab] operator-private.pdf/).count(), 0);assert.deepEqual(errors, []);
    results.push({ test: "operator account switch clears signed document links and ignores a delayed previous-operator reply", theme, passed: true });
  } finally { release?.();await context.close(); }
}
async function productionTargetFlow(width, theme) {
  const { page, context, errors } = await fixtureContext(fixtures.browser, width, theme, "ADMIN");let reads = 0;let privateReads = 0;let writes = 0;
  try {
    await page.route("**/api/admin/document-access", route => json(route, { ready: true }));
    await page.route("**/api/admin/approvals?*", route => {
      const id = new URL(route.request().url()).searchParams.get("driverId");assert.ok(["synthetic-target", "synthetic-second-target"].includes(id));reads++;
      return json(route, { merchants: [], drivers: [{ ...driverApproval, id, user: { ...driverApproval.user, name: id === "synthetic-target" ? "Synthetic target General" : "Synthetic second General" } }], pending: { merchants: 0, drivers: 0 } });
    });
    await page.route("**/api/admin/approvals/documents*", route => {
      if (route.request().method() !== "GET") { writes++;return json(route, { error: "No review was confirmed in this scenario" }, 500); }
      privateReads++;return json(route, { documents: [document()], notice: "Synthetic private file. No external register was checked." });
    });
    // The local server deliberately has no hosted administrator session. Record
    // its unchanged fail-closed boundary, then deliver only the build's own
    // prerendered HTML through controlled document transport. Real Next chunks,
    // routing and useSearchParams run in Chromium; authenticated route access is
    // still unverified and must never be inferred from this client acceptance.
    const targetUrl = new URL("/admin/approvals?driverId=synthetic-target#driver-synthetic-target", base);
    const protectedResponse = await page.request.get(targetUrl.href);
    assert.equal(protectedResponse.status(), 503);
    assert.equal((await protectedResponse.json()).error, "Authentication unavailable");
    protectedRouteFacts.push({ width, theme, status: 503, error: "Authentication unavailable", authenticatedRouteVerified: false });
    const artifactPath = ".next/server/app/admin/approvals.html";
    const artifact = readFileSync(new URL("../" + artifactPath, import.meta.url));
    artifactManifest[artifactPath] = createHash("sha256").update(artifact).digest("hex");
    await page.route(`${base.origin}/admin/approvals?*`, route => route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: artifact }) : route.continue());
    const response = await page.goto(targetUrl.href);assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: "Synthetic target General", exact: true }).waitFor();assert.equal(reads, 1);assert.equal(privateReads, 0);
    assert.equal(await page.locator("#driver-synthetic-target").count(), 1);
    await page.getByRole("button", { name: "Open", exact: true }).click();await page.getByRole("button", { name: "Verify expiry", exact: true }).waitFor();
    assert.equal(privateReads, 1);assert.equal(writes, 0);
    // Next's supported native-history integration updates useSearchParams
    // without reloading the document or retaining the previous driver's panel.
    await page.evaluate(() => history.pushState(null, "", "/admin/approvals?driverId=synthetic-second-target#driver-synthetic-second-target"));
    await page.getByRole("heading", { name: "Synthetic second General", exact: true }).waitFor();
    assert.equal(reads, 2);assert.equal(await page.getByRole("heading", { name: "Synthetic target General", exact: true }).count(), 0);
    assert.equal(await page.getByText("synthetic-private-licence.pdf", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Open", exact: true }).click();await page.getByRole("button", { name: "Verify expiry", exact: true }).waitFor();
    await checkThemeLayout(page, theme);await screenshot(page, `${fixtures.output}/production-target-${width}-${theme}.png`);assert.deepEqual(errors, []);
    results.push({ test: "compiled Next client consumes targeted-driver link, follows same-page history changes and retires old private panel", width, theme, passed: true, runtime: "production prerendered HTML delivered by intercepted document transport; real Next assets/router, controlled HTTP/session", authenticatedRouteVerified: false });
  } finally { await context.close(); }
}
async function targetNavigationFlow(theme) {
  const fixture = await open("admin", 390, theme);const { page, context, errors } = fixture;let release;
  try {
    await page.route("**/api/admin/document-access", route => json(route, { ready: true }));
    await page.route("**/api/admin/approvals?*", async route => {
      const id = new URL(route.request().url()).searchParams.get("driverId");
      if (id === "synthetic-middle") await new Promise(resolve => { release = resolve; });
      return json(route, { merchants: [], drivers: [{ ...driverApproval, id, user: { ...driverApproval.user, name: id + " General" } }], pending: { merchants: 0, drivers: 0 } }).catch(() => {});
    });
    await page.route("**/api/admin/approvals/documents*", route => json(route, { documents: [document()], notice: "Synthetic private document" }));
    await fixture.go("&driverId=synthetic-first");await page.getByRole("heading", { name: "synthetic-first General", exact: true }).waitFor();
    await page.getByRole("button", { name: "Open", exact: true }).click();await page.getByText("synthetic-private-licence.pdf", { exact: true }).waitFor();
    await page.evaluate(() => window.fixture.navigate("synthetic-middle"));
    await page.getByText("synthetic-private-licence.pdf", { exact: true }).waitFor({ state: "detached" });
    for (let i = 0; !release && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));assert.ok(release);
    await page.evaluate(() => window.fixture.navigate("synthetic-last"));await page.getByRole("heading", { name: "synthetic-last General", exact: true }).waitFor();
    release();release = undefined;await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByRole("heading", { name: /synthetic-(first|middle) General/ }).count(), 0);assert.equal(await page.getByText("synthetic-private-licence.pdf", { exact: true }).count(), 0);assert.deepEqual(errors, []);
    results.push({ test: "same-page driver navigation retires old document links and ignores a delayed previous-target approval response", theme, passed: true });
  } finally { release?.();await context.close(); }
}
try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) { await applicantFlow(width, theme);await adminFlow(width, theme);await driverFlow(width, theme);await productionTargetFlow(width, theme); }
  for (const theme of ["light", "dark"]) { await accountSwitchFlow(theme);await operatorAccountSwitchFlow(theme);await targetNavigationFlow(theme); }
  assert.equal(results.length, 22);console.log(JSON.stringify({ passed: true, checks: results.length, synthetic: true, evidence: fixtures.output }));
} finally {
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, privateStorageVerified: false, harness: "18 actual source component/Zustand groups with controlled navigation/file transport; 4 compiled Next client groups with intercepted prerendered document transport and real Next assets/router. All HTTP/identity/storage synthetic; protected authenticated route is unverified.", sourceManifest, artifactManifest, protectedRouteFacts, expectedChecks: 22, complete: results.length === 22, results }, null, 2));await fixtures.browser.close();
}
