import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Actual operations component, theme and Zustand session store. Only Next links,
// HTTP responses and invocation of the registered polling callback are controlled.
// No production account, real provider, PostgreSQL write or handset is exercised.
const fixtures = await launchFixtures("operations-account-browser");
const results = [];
const root = fileURLToPath(new URL("../", import.meta.url));
const paths = ["app/admin/operations/page.tsx", "lib/store.ts", "scripts/verify-operations-account-browser.mjs"];
const sourceManifest = Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const compiled = await build({
  stdin: { resolveDir: root, sourcefile: "operations-account-fixture.tsx", loader: "tsx", contents: `
    import React from 'react';import{createRoot}from'react-dom/client';import Operations from './app/admin/operations/page';
    import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
    const interval=window.setInterval.bind(window);
    window.fixture={account:(id,role='ADMIN')=>useSession.getState().setProfile({userId:id,role,name:id,email:id+'@example.test'})};
    window.setInterval=(callback,ms,...args)=>{if(ms===10000)window.fixture.poll=()=>callback(...args);return interval(callback,ms,...args)};
    window.fixture.account('synthetic-a');
    createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="mx-auto max-w-7xl p-4"><Operations/></main></ThemeProvider>);` },
  bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "controlled-next-links", setup(builder) {
    builder.onResolve({ filter: /^next\/link$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "jsx", resolveDir: root, contents: `import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>} ` }));
  } }],
});
const javascript = compiled.outputFiles[0].text;
let css;
async function open(width, theme) {
  const fixture = await fixtureContext(fixtures.browser, width, theme);
  if (!css) {
    const response = await fixture.page.request.get(new URL("/agent", base).href); assert.equal(response.status(), 200);
    css = [...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join("");
    assert.ok(css, "Use current production-build theme CSS");
  }
  await fixture.page.route("**/__operations-account.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await fixture.page.route("**/__operations-account", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__operations-account.js"></script></body></html>` }));
  return { ...fixture, go: () => fixture.page.goto(new URL("/__operations-account", base).href) };
}
const report = owner => ({
  active: [], awaitingMerchant: [], awaitingDispatch: [], preparing: [], readyToCollect: [],
  paymentPending: { items: [], total: 0, olderThanSeconds: 900 },
  fleet: { drivers: [], online: 0, busy: 0, freshGps: 0, staleGps: 0 },
  attention: { staleGpsOnActiveTrips: 0, merchantsOverdue: 0, dispatchExhausted: 0, awaitingDispatch: 0, activeTrips: 0, preparing: 0, readyToCollect: 0, paymentPending: 0, unconfirmedPickupStores: 0 },
  documentExpiry: { checkedAt: "2026-10-18T12:00:00Z", totalApproved: 1, totalAttention: 1, limit: 100, truncated: false, reminderDays: 7,
    counts: { current: 0, expiring: 0, expired: 0, rejected: 0, unknown: 1 },
    items: [{ id: "synthetic-driver", name: `${owner} private General`, status: "OFFLINE", expiryStatus: "unknown", canReceiveNewJobs: true, nextExpiryDate: null, pendingReplacement: false, missingKinds: ["license", "registration"], pendingKinds: [], nextAction: "Review missing dates with this General.", href: "/admin/approvals?driverId=synthetic-driver#driver-synthetic-driver" }],
  },
  health: null, recentEvents: [], checkedAt: "2026-10-18T12:00:00Z",
  config: { offerTtlSeconds: 45, dispatchMaxSeconds: 300, merchantResponseSeconds: 120, locationFreshnessSeconds: 90, locationAccuracyMetres: 200 },
});
const settled = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function waitForHold(read) { for (let i = 0; !read() && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(read(), "Controlled pending request must reach its response boundary"); }

async function layout(width, theme) {
  const fixture = await open(width, theme); const { page, context, errors } = fixture;
  try {
    await page.route("**/api/admin/operations", route => json(route, report("synthetic-a")));
    await fixture.go(); await page.getByText(/synthetic-a private General/).waitFor();
    await checkThemeLayout(page, theme); await screenshot(page, `${fixtures.output}/operations-${width}-${theme}.png`); assert.deepEqual(errors, []);
    results.push({ test: "Operations and expiry queue retain theme, readable text and responsive layout", width, theme, passed: true });
  } finally { await context.close(); }
}

async function switching(theme) {
  const fixture = await open(390, theme); const { page, context, errors } = fixture;
  let pauseOwner = null, release, rejectCurrentC = false; const reads = [];
  try {
    await page.route("**/api/admin/operations", async route => {
      const owner = route.request().headers()["x-nowww-user-id"]; reads.push(owner);
      if (owner === "synthetic-c" && rejectCurrentC) return json(route, { error: "Synthetic server denied the changed scope" }, 403);
      if (pauseOwner === owner) { pauseOwner = null; await new Promise(resolve => { release = resolve; }); }
      return json(route, report(owner)).catch(() => {});
    });
    await fixture.go(); await page.getByText(/synthetic-a private General/).waitFor();
    pauseOwner = "synthetic-a"; await page.getByRole("button", { name: "Refresh", exact: true }).click(); await waitForHold(() => release);
    await page.evaluate(() => window.fixture.account("synthetic-b"));
    await page.getByText(/synthetic-b private General/).waitFor(); assert.equal(await page.getByText(/synthetic-a private General/).count(), 0);
    release(); release = undefined; await settled(page);
    assert.equal(await page.getByText(/synthetic-a private General/).count(), 0, "Late former-owner response cannot replace current data");
    pauseOwner = "synthetic-c"; await page.evaluate(() => window.fixture.account("synthetic-c")); await waitForHold(() => release);
    assert.equal(await page.getByText(/synthetic-b private General/).count(), 0, "Prior details clear while new account read is pending");
    rejectCurrentC = true; const before = reads.length;
    await page.evaluate(() => window.fixture.account("synthetic-c", "USER"));
    await page.getByText("Your administrator access could not be verified. Sign in again to view live operations.", { exact: true }).waitFor();
    release(); release = undefined; await settled(page);
    assert.equal(await page.getByText(/synthetic-[abc] private General/).count(), 0, "Role loss removes all cached details and rejects pending data");
    assert.equal(reads.length, before + 1, "A role change needs a fresh server authorization decision");
    await page.evaluate(() => window.fixture.account("synthetic-d", "USER"));
    await page.getByText(/synthetic-d private General/).waitFor();
    assert.equal(await page.getByText(/synthetic-[abc] private General/).count(), 0);
    await page.evaluate(() => window.fixture.account("", ""));
    await page.getByText("Sign in with your administrator account to view live operations.", { exact: true }).waitFor();
    assert.equal(await page.getByText(/synthetic-d private General/).count(), 0); assert.deepEqual(errors, []);
    results.push({ test: "Account remount clears previous data; late A cannot overwrite B; changed role retires pending C and reauthorizes; server-authorized legacy USER operator works; sign-out clears all", theme, passed: true });
  } finally { release?.(); await context.close(); }
}

async function denied(theme) {
  const fixture = await open(390, theme); const { page, context, errors } = fixture; let status = 200;
  try {
    await page.route("**/api/admin/operations", route => status === 200 ? json(route, report("synthetic-a")) : route.fulfill({ status, contentType: "text/plain", body: "" }));
    await fixture.go(); await page.getByText(/synthetic-a private General/).waitFor();
    for (const code of [401, 403]) {
      status = code; await page.evaluate(() => window.fixture.poll());
      await page.getByText("Your administrator access could not be verified. Sign in again to view live operations.", { exact: true }).waitFor();
      assert.equal(await page.getByText(/synthetic-a private General/).count(), 0, `${code} clears old report even when body is not JSON`);
      status = 200; await page.evaluate(() => window.fixture.poll()); await page.getByText(/synthetic-a private General/).waitFor();
    }
    assert.deepEqual(errors, []);
    results.push({ test: "Background 401 and 403 immediately clear report even with empty non-JSON responses; authorized recovery reloads it", theme, passed: true });
  } finally { await context.close(); }
}

async function pollFailure(theme) {
  const fixture = await open(390, theme); const { page, context, errors } = fixture; let fail = false;
  try {
    await page.route("**/api/admin/operations", route => fail ? json(route, { error: "Synthetic operations read unavailable" }, 503) : json(route, report("synthetic-a")));
    await fixture.go(); await page.getByText(/synthetic-a private General/).waitFor();
    fail = true; await page.evaluate(() => window.fixture.poll());
    await page.getByText("Synthetic operations read unavailable", { exact: true }).waitFor();
    await page.getByText("Showing the last received information. Refresh to retry; the details below may be out of date.", { exact: true }).waitFor();
    assert.equal(await page.getByText(/synthetic-a private General/).count(), 1, "Transient failure retains same authorized owner's last state with a visible warning");
    fail = false; await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByText("Synthetic operations read unavailable", { exact: true }).waitFor({ state: "detached" });
    assert.equal(await page.getByText(/synthetic-a private General/).count(), 1); assert.deepEqual(errors, []);
    results.push({ test: "Background failure is visible with stale-data notice; explicit refresh recovers same-owner report", theme, passed: true });
  } finally { await context.close(); }
}

try {
  for (const theme of ["light", "dark"]) {
    for (const width of [390, 1280]) await layout(width, theme);
    await switching(theme); await denied(theme); await pollFailure(theme);
  }
  fixtures.report(results, 10);
  writeFileSync(`${fixtures.output}/source-manifest.json`, JSON.stringify(sourceManifest, null, 2) + "\n");
  assert.equal(results.length, 10); console.log(JSON.stringify({ passed: results.length, failed: 0, report: `${fixtures.output}/report.json` }));
} finally { await fixtures.browser.close(); }
