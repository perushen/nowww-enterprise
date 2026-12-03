import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Actual production role screens with controlled HTTP/session responses. The
// separate receipt account-switch harness imports the actual page and Zustand
// store, replacing only its Next router and navigation shell boundaries.
// These are UI acceptance checks, not proof of database/provider operations.
const fixtures = await launchFixtures("web-completion-browser");
const results = [];
const root = fileURLToPath(new URL("../", import.meta.url));
const paths = ["app/track/[id]/page.tsx", "app/merchant/page.tsx", "app/receipt/[id]/page.tsx", "lib/store.ts", "lib/payment-refund-copy.ts", "scripts/verify-web-completion-browser.mjs"];
const sourceManifest = Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const bookingId = "synthetic-collection-order";
const collectionCode = "654321";
const order = () => ({ id: bookingId, type: "GROCERY", status: "ARRIVED", merchantStatus: "READY", paymentStatus: "PAID", fulfillment: "collection", total: 90, vendorId: "synthetic-store", createdAt: new Date().toISOString(), vendor: { businessName: "Synthetic collection merchant" }, storeAddress: "Synthetic Umkomaas storefront", aiAgentLog: { items: [{ name: "Synthetic paid rice pack", quantity: 2 }] } });
const receipt = (name = "Synthetic original paid rice") => ({ bookingId, service: "GROCERY", currency: "ZAR", status: "COMPLETED", paymentStatus: "PAID", totalCents: 9000, chargedCents: 9000, creditAppliedCents: 0, transportCents: 0, paidAt: new Date().toISOString(), completedAt: new Date().toISOString(), items: [{ name, quantity: 2, unitPriceCents: 4500, lineTotalCents: 9000 }], refund: { status: "NONE", amountCents: null }, substitutions: [{ original: name, replacement: "Synthetic approved same-price rice", variant: "1kg", quantity: 1 }], goodsRefundedCents: 4500, goodsRefunds: [{ reference: "synthetic-confirmed-refund", item: name, quantity: 1, amountCents: 4500, currency: "ZAR", status: "CONFIRMED" }, { reference: "synthetic-failed-refund", item: "Synthetic failed goods adjustment", quantity: 1, amountCents: 500, currency: "ZAR", status: "FAILED" }] });

async function assertBadgeContrast(locator) {
  const ratio = await locator.evaluate(element => {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const luminance = channels => channels.slice(0, 3).map(x => x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
    const layers = []; let current = element;
    while (current) { layers.push(getComputedStyle(current).backgroundColor); current = current.parentElement; }
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, 1, 1);
    for (const layer of layers.reverse()) { ctx.fillStyle = layer; ctx.fillRect(0, 0, 1, 1); }
    const background = luminance([...ctx.getImageData(0, 0, 1, 1).data]);
    ctx.fillStyle = getComputedStyle(element).color; ctx.fillRect(0, 0, 1, 1);
    const text = luminance([...ctx.getImageData(0, 0, 1, 1).data]);
    return (Math.max(text, background) + .05) / (Math.min(text, background) + .05);
  });
  assert.ok(ratio >= 4.5, `Small status text must meet 4.5:1 contrast; got ${ratio.toFixed(2)}`);
  return ratio;
}

async function collectionFlow(width, theme) {
  const customer = await fixtureContext(fixtures.browser, width, theme, "USER");
  const merchant = await fixtureContext(fixtures.browser, width, theme, "VENDOR");
  const state = order(); const attempts = []; let dispatchReads = 0;
  try {
    await customer.page.route("**/api/drivers/**", route => { dispatchReads++; return json(route, { error: "Collection must not dispatch" }, 500); });
    await customer.page.route(`**/api/bookings/${bookingId}`, route => json(route, { booking: { ...state, otpCode: collectionCode, otpVerified: state.status === "COMPLETED" } }));
    await customer.page.route(`**/api/bookings/${bookingId}/substitutions`, route => json(route, { lines: [], offers: [], customer: true }));
    await customer.page.route(`**/api/bookings/${bookingId}/partial-fulfilment`, route => json(route, { enabled: false, lines: [], adjustments: [], customer: true }));
    await customer.page.route(`**/api/bookings/${bookingId}/rating`, route => json(route, { rating: null }));
    await customer.page.goto(new URL(`/track/${bookingId}`, base).href);
    await customer.page.getByText(collectionCode, { exact: true }).waitFor();
    await customer.page.getByRole("heading", { name: "Collect at the store", exact: true }).waitFor();
    assert.equal(await customer.page.getByRole("button", { name: /collected|complete|finish/i }).count(), 0, "The customer cannot complete collection themselves");
    assert.equal(await customer.page.getByText(/General assigned|General is outside/, { exact: false }).count(), 0, "Collection has no driver timeline");
    // An explicit app preference must win over the handset's OS appearance.
    await customer.page.emulateMedia({ colorScheme: theme === "dark" ? "light" : "dark" });
    const readinessContrast = await assertBadgeContrast(customer.page.getByText("Ready for collection", { exact: true }));
    await checkThemeLayout(customer.page, theme);
    await screenshot(customer.page, `${fixtures.output}/collection-customer-${width}-${theme}.png`);
    await merchant.page.route("**/api/vendors/me", async route => {
      // The collection acknowledgement can arrive before the dashboard read.
      // Keep this boundary slow enough to expose assertions that mistake the
      // success notice for an already-rendered authoritative order refresh.
      if (state.status === "COMPLETED") await new Promise(resolve => setTimeout(resolve, 800));
      return json(route, { vendor: { id: "synthetic-store", businessName: "Synthetic collection merchant", services: ["GROCERY"], approvalStatus: "APPROVED", products: [] }, recentDemand: [{ ...state }], metrics: { productCount: 0, weekDemand: 1, weekGmvPaid: 90 } });
    });
    await merchant.page.route("**/api/vendors/payouts", route => json(route, { balance: { owedCents: 0, unsettledCents: 9000, inFlightCents: 0, readyCents: 0, paidCents: 0, currency: "ZAR" }, recent: [] }));
    await merchant.page.route("**/api/vendors/orders/collect", route => {
      const body = route.request().postDataJSON(); attempts.push(body);
      assert.equal(body.bookingId, bookingId);
      assert.equal(route.request().headers()["x-nowww-user-id"], "synthetic-browser-vendor");
      if (body.code !== collectionCode) return json(route, { error: "Synthetic collection code does not match" }, 409);
      state.status = "COMPLETED"; return json(route, { ok: true });
    });
    await merchant.page.goto(new URL("/merchant", base).href);
    const input = merchant.page.getByLabel("Customer’s six-digit handover code", { exact: true });
    await input.waitFor();
    assert.equal(await input.inputValue(), "", "The merchant does not receive the customer's secret code in advance");
    const finish = merchant.page.getByRole("button", { name: "Verify collection & finish", exact: true });
    assert.equal(await finish.isDisabled(), true);
    await input.fill("000000"); await finish.click();
    await merchant.page.getByText("Synthetic collection code does not match", { exact: true }).waitFor();
    assert.equal(state.status, "ARRIVED");
    await checkThemeLayout(merchant.page, theme);
    await screenshot(merchant.page, `${fixtures.output}/collection-merchant-${width}-${theme}.png`);
    await input.fill(collectionCode); await finish.click();
    await merchant.page.getByText("Collection verified. The customer receipt is ready.", { exact: true }).waitFor();
    await input.waitFor({ state: "detached" });
    assert.equal(await merchant.page.getByLabel("Customer’s six-digit handover code", { exact: true }).count(), 0);
    await customer.page.getByText("Collected", { exact: true }).waitFor();
    const verifiedContrast = await assertBadgeContrast(customer.page.getByText("OTP verified", { exact: true }));
    assert.equal(attempts.length, 2); assert.equal(dispatchReads, 0);
    assert.deepEqual(customer.errors, []); assert.deepEqual(merchant.errors, []);
    results.push({ test: "customer-only code → merchant rejects incorrect code → merchant verifies collection → customer sees completion without self-completion or driver timeline", width, theme, passed: true, confirmationAttempts: attempts.length, driverUiRequests: dispatchReads, readinessContrast, verifiedContrast });
  } finally { await customer.context.close(); await merchant.context.close(); }
}

async function receiptFlow(width, theme) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme, "USER");
  try {
    await page.route(`**/api/bookings/${bookingId}/receipt`, route => json(route, { receipt: receipt() }));
    await page.goto(new URL(`/receipt/${bookingId}`, base).href);
    await page.getByText("2 × Synthetic original paid rice", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Agreed replacements", exact: true }).waitFor();
    await page.getByText(/Original paid line retained above/).waitFor();
    await page.getByText(/Provider-confirmed refund; bank timing varies/).waitFor();
    await page.getByText(/This is not a confirmed refund/).waitFor();
    assert.match(await page.getByText(/Confirmed goods refunds:/).innerText(), /45[.,]00/);
    assert.match(await page.locator("dl").innerText(), /90[.,]00/, "Goods adjustments do not overwrite the original charge");
    await checkThemeLayout(page, theme);
    await screenshot(page, `${fixtures.output}/receipt-adjustments-${width}-${theme}.png`);
    assert.deepEqual(errors, []);
    results.push({ test: "receipt retains paid snapshots, approved replacement and separate confirmed/failed goods refunds", width, theme, passed: true });
  } finally { await context.close(); }
}

async function accountSwitchFlow(theme) {
  const compiled = await build({ stdin: { resolveDir: root, sourcefile: "receipt-account-fixture.tsx", loader: "tsx", contents: `import React from 'react';import{createRoot}from'react-dom/client';import ReceiptPage from './app/receipt/[id]/page';import{useSession}from './lib/store';window.fixture={account:id=>useSession.getState().setProfile({userId:id,role:'USER',name:id,email:id+'@example.test'})};window.fixture.account('synthetic-a');createRoot(document.getElementById('fixture-root')).render(<ReceiptPage/>);` }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "isolated-navigation-boundaries", setup(builder) {
    builder.onResolve({ filter: /^(next\/navigation|next\/link|@\/components\/site\/app-shell)$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "jsx", resolveDir: root, contents: args.path === "next/navigation" ? `export function useParams(){return{id:'${bookingId}'}}` : args.path === "next/link" ? `import React from'react';export default function Link({href,...props}){return<a href={href} {...props}/>}` : `import React from'react';export function AppShell({children}){return<div className="bg-bg text-foreground min-h-screen">{children}</div>}` }));
  } }] });
  const javascript = compiled.outputFiles[0].text;
  const { context, page, errors } = await fixtureContext(fixtures.browser, 390, theme, "USER");
  let release; let reads = 0;
  try {
    const shell = await page.request.get(new URL("/agent", base).href); assert.equal(shell.status(), 200);
    const css = [...(await shell.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join(""); assert.ok(css);
    await page.route("**/__receipt-account.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
    await page.route("**/__receipt-account", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${css}</head><body><div id="fixture-root"></div><script src="/__receipt-account.js"></script></body></html>` }));
    await page.route(`**/api/bookings/${bookingId}/receipt`, async route => {
      reads++; const owner = route.request().headers()["x-nowww-user-id"];
      if (owner === "synthetic-b") await new Promise(resolve => { release = resolve; });
      return json(route, { receipt: receipt(`${owner} private paid item`) }).catch(() => {});
    });
    await page.goto(new URL("/__receipt-account", base).href);
    await page.getByText("2 × synthetic-a private paid item", { exact: true }).waitFor();
    await page.evaluate(() => window.fixture.account("synthetic-b"));
    await page.getByText("Loading your receipt…", { exact: true }).waitFor();
    assert.equal(await page.getByText(/synthetic-a private paid item/).count(), 0);
    await page.waitForFunction(() => document.querySelector("[role=status]")?.textContent === "Loading your receipt…");
    // Wait for the controlled request itself before changing identity again.
    for (let i = 0; !release && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(release);
    await page.evaluate(() => window.fixture.account("synthetic-c"));
    await page.getByText("2 × synthetic-c private paid item", { exact: true }).waitFor();
    release(); release = undefined;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByText(/synthetic-[ab] private paid item/).count(), 0, "Late previous-account responses cannot restore private data");
    assert.equal(reads, 3); assert.deepEqual(errors, []);
    await checkThemeLayout(page, theme);
    results.push({ test: "actual receipt page retires previous-account private data immediately and ignores delayed previous-owner response", theme, passed: true, harness: "actual page + Zustand; Next navigation and AppShell boundaries isolated" });
  } finally { release?.(); await context.close(); }
}

async function testTokenRefundFlow(theme, paymentStatus, overdue = false) {
  const { context, page, errors } = await fixtureContext(fixtures.browser, 390, theme, "USER");
  const state = { ...order(), type: overdue ? "GROCERY" : "RIDE", vendorId: overdue ? "synthetic-store" : null, vendor: overdue ? { businessName: "Synthetic collection merchant" } : null, merchantStatus: "PENDING", fulfillment: "delivery", status: overdue ? "PENDING" : "CANCELLED", paymentStatus, paymentProvider: "x402", merchantOverdue: overdue, otpCode: null };
  try {
    await page.route(`**/api/bookings/${bookingId}`, route => json(route, { booking: state }));
    await page.goto(new URL(`/track/${bookingId}`, base).href);
    await page.getByText("Test crypto payment — no real money.", { exact: true }).waitFor();
    if (overdue) await page.getByText(/A separate test-token refund needs review/).waitFor();
    else {
      await page.getByText(paymentStatus === "REFUNDED" ? "Check the test-token refund record" : "Test-token refund needs review", { exact: true }).waitFor();
      await page.getByText(paymentStatus === "REFUNDED" ? /No bank refund applies/ : /No test-token return transfer has been confirmed/).waitFor();
    }
    const body = await page.locator("body").innerText();
    assert.doesNotMatch(body, /Refund sent to your bank|We're arranging your refund|Your bank decides|cancel for a refund/);
    await checkThemeLayout(page, theme);
    if (!overdue && paymentStatus === "PAID") await screenshot(page, `${fixtures.output}/test-token-refund-${theme}.png`);
    assert.deepEqual(errors, []);
    results.push({ test: `test-token ${overdue ? "merchant delay" : paymentStatus} tracking cannot promise a bank refund or completed return transfer`, theme, passed: true });
  } finally { await context.close(); }
}

try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) await collectionFlow(width, theme);
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) await receiptFlow(width, theme);
  for (const theme of ["light", "dark"]) await accountSwitchFlow(theme);
  for (const theme of ["light", "dark"]) {
    await testTokenRefundFlow(theme, "PAID");
    await testTokenRefundFlow(theme, "REFUNDED");
    await testTokenRefundFlow(theme, "PAID", true);
  }
  assert.equal(results.length, 16);
  console.log(JSON.stringify({ checks: results.length, passed: true, synthetic: true, liveProvidersVerified: false, evidence: fixtures.output }));
} finally {
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, delayedCompletedDashboardReadMs: 800, delayedRefreshPurpose: "Verify form retirement after the authoritative dashboard read, independently of the earlier collection acknowledgement notice", sourceManifest, expectedChecks: 16, complete: results.length === 16, results }, null, 2));
  await fixtures.browser.close();
}
