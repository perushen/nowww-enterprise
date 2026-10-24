import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Actual checkout component/store/theme with controlled HTTP, identity, routing
// and injected wallet. Signature bytes are fixtures: this is not a wallet,
// provider, cryptographic-signature, testnet-settlement or real-device proof.
const fixtures = await launchFixtures("x402-browser");
const verifyStyles = process.env.NOWWW_X402_UI_NO_CSS !== "1";
const results = [];
const paths = ["app/checkout/x402/page.tsx", "app/checkout/x402/X402Checkout.tsx", "scripts/verify-x402-browser.mjs"];
const manifest = () => Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(path)).digest("hex")]));
const sourceManifest = manifest();
const root = process.cwd();
const bundle = await build({ stdin: { resolveDir: root, sourcefile: "x402-ui-fixture.tsx", loader: "tsx", contents: `
  import React from'react';import{createRoot}from'react-dom/client';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';import Screen from'./app/checkout/x402/X402Checkout';
  window.x402Fixture={account:id=>useSession.getState().setProfile({userId:id,email:id+'@example.test',role:'USER',name:id})};window.x402Fixture.account('synthetic-a');
  createRoot(document.getElementById('fixture-root')).render(<ThemeProvider><main id="main-content" className="container-narrow py-8"><Screen/></main></ThemeProvider>);`
}, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' }, plugins: [{ name: "controlled-next-navigation", setup(builder) {
  builder.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: "x402-next-fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "x402-next-fixture" }, args => ({ loader: "jsx", resolveDir: root, contents: args.path.endsWith("link") ? `import React from'react';export default function Link({children,prefetch,...props}){return <a {...props}>{children}</a>}` : `export function useSearchParams(){return new URLSearchParams(window.location.search)}` }));
} }] });
const javascript = bundle.outputFiles[0].text;
const api = "**/api/checkout/x402*";
const recipient = `0x${"22".repeat(20)}`;
const nonce = `0x${"11".repeat(32)}`;
let styles;
function snapshot(status = null, overrides = {}) {
  const requirements = { scheme: "exact", network: "eip155:84532", amount: "1000000", asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", payTo: recipient, maxTimeoutSeconds: 120, extra: { name: "USDC", version: "2", assetTransferMethod: "eip3009", paymentFlow: "upfront" } };
  const attempt = status === null ? null : { id: "synthetic-attempt", status, amountCents: 10000, atomicAmount: "1000000", asset: requirements.asset, network: requirements.network, payTo: recipient, expiresAt: new Date(Date.now() + 120000).toISOString(), nonce, requirements, required: { x402Version: 2, resource: { url: new URL("/api/checkout/x402?bookingId=booking-a", base).href, description: "Synthetic order payment", mimeType: "application/json" }, accepts: [requirements] }, rate: { atomicNumerator: "100", zarMinorDenominator: "1", source: "Synthetic test fixture conversion", observedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 180000).toISOString() }, transaction: status === "PAID" || status === "SETTLED" ? `0x${"33".repeat(32)}` : null };
  return { bookingId: "booking-a", amountCents: 10000, currency: "ZAR", mode: "test", available: true, attempt, ...overrides };
}
async function open(width, theme, wallet = true) {
  const fixture = await fixtureContext(fixtures.browser, width, theme);
  if (verifyStyles && !styles) { const response = await fixture.page.request.get(new URL("/agent", base).href); assert.equal(response.status(), 200); styles = [...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join(""); assert.ok(styles); }
  if (wallet) await fixture.context.addInitScript(() => {
    window.walletCalls = []; window.walletChain = "0x14a34";
    window.ethereum = { request: async ({ method, params }) => {
      window.walletCalls.push({ method, params });
      if (method === "eth_chainId") return window.walletChain;
      if (method === "eth_requestAccounts") return `0x${"44".repeat(20)}`.split(",");
      if (method === "eth_signTypedData_v4") {
        if (window.walletReject) throw { code: 4001, message: "Synthetic wallet cancelled" };
        if (window.holdWallet) await new Promise(resolve => { window.releaseWallet = resolve; });
        return `0x${"aa".repeat(65)}`;
      }
      throw new Error("Unexpected fixture wallet operation");
    } };
  });
  await fixture.page.route("**/__x402-fixture.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await fixture.page.route("**/__x402-fixture?*", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${styles || ""}</head><body><div id="fixture-root"></div><script src="/__x402-fixture.js"></script></body></html>` }));
  return { ...fixture, go: () => fixture.page.goto(new URL("/__x402-fixture?bookingId=booking-a", base).href) };
}
const approve = page => page.getByRole("button", { name: "Approve test payment in wallet", exact: true });
const read = page => page.getByRole("button", { name: "Check saved payment status", exact: true });
const prepare = page => page.getByRole("button", { name: "Review test payment", exact: true });

async function layout(width, theme) {
  const { context, page, errors, go } = await open(width, theme);
  let posts = 0;
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, snapshot("PREPARED")); });
    await go(); await approve(page).waitFor(); assert.equal(posts, 0); assert.deepEqual(await page.evaluate(() => window.walletCalls), []);
    if (verifyStyles) { await checkThemeLayout(page, theme); await screenshot(page, `${fixtures.output}/review-${width}-${theme}.png`); }
    assert.deepEqual(errors, []); results.push({ test: verifyStyles ? "saved terms render without wallet or mutation; responsive layout and theme contrast" : "unstyled functional precheck: saved terms render without wallet or mutation; layout/contrast unverified", width, theme, passed: true });
  } finally { await context.close(); }
}
async function explicitWallet(theme) {
  const { context, page, errors, go } = await open(390, theme); let row = snapshot(), prepareCount = 0, paidCount = 0, proof;
  try {
    await page.route(api, route => {
      if (route.request().method() === "GET") return json(route, row);
      assert.deepEqual(route.request().postDataJSON(), { bookingId: "booking-a" });
      const encoded = route.request().headers()["payment-signature"];
      if (!encoded) { prepareCount++; row = snapshot("PREPARED"); return json(route, row, 402); }
      paidCount++; proof = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")); row = { ...row, attempt: { ...row.attempt, status: "PAID", transaction: `0x${"33".repeat(32)}` } }; return json(route, row);
    });
    await go(); await prepare(page).waitFor(); assert.deepEqual(await page.evaluate(() => window.walletCalls), []); assert.equal(prepareCount + paidCount, 0);
    await prepare(page).click(); await approve(page).waitFor(); assert.equal(prepareCount, 1); assert.equal(paidCount, 0); assert.deepEqual(await page.evaluate(() => window.walletCalls), []);
    const reviewed = row.attempt;
    await approve(page).click(); await page.getByText("Test payment confirmed and recorded. This is not live settlement.", { exact: true }).waitFor();
    assert.equal(paidCount, 1); assert.equal(await approve(page).count(), 0);
    const calls = await page.evaluate(() => window.walletCalls);
    assert.deepEqual(calls.map(call => call.method), ["eth_chainId", "eth_requestAccounts", "eth_signTypedData_v4"]);
    const typed = JSON.parse(calls[2].params[1]);
    assert.deepEqual(typed.domain, { name: "USDC", version: "2", chainId: 84532, verifyingContract: reviewed.asset });
    assert.equal(typed.primaryType, "TransferWithAuthorization"); assert.equal(typed.message.to, recipient); assert.equal(typed.message.value, "1000000"); assert.equal(typed.message.nonce, nonce); assert.equal(typed.message.validBefore, String(Math.floor(Date.parse(reviewed.expiresAt) / 1000)));
    assert.equal(proof.x402Version, 2); assert.deepEqual(proof.accepted, reviewed.requirements); assert.deepEqual(proof.resource, reviewed.required.resource); assert.deepEqual(proof.payload.authorization, typed.message);
    await read(page).click(); assert.equal(prepareCount, 1); assert.equal(paidCount, 1); assert.equal((await page.evaluate(() => window.walletCalls)).length, 3);
    assert.deepEqual(errors, []); results.push({ test: "explicit prepare402, immutable review and wallet approval; one proof POST and read-only receipt recovery", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function interruptedPayment(theme) {
  const { context, page, errors, go } = await open(390, theme); let signedPosts = 0, reads = 0; const row = snapshot("PREPARED");
  try {
    await page.route(api, route => { if (route.request().method() === "GET") { reads++; return json(route, row); } signedPosts++; return route.abort("internetdisconnected"); });
    await go(); await approve(page).click(); await page.getByRole("alert").filter({ hasText: "signed payment outcome is unverified" }).waitFor();
    assert.equal(signedPosts, 1); assert.equal(await approve(page).count(), 0);
    await read(page).click(); assert.equal(await approve(page).count(), 0); assert.equal(signedPosts, 1);
    await page.reload(); await page.getByText(/previous action has an unverified outcome/).waitFor(); assert.equal(await approve(page).count(), 0); assert.equal(signedPosts, 1); assert.ok(reads >= 3);
    assert.deepEqual(await page.evaluate(() => window.walletCalls), [], "Reload cannot silently reconnect or re-sign");
    const storage = await page.evaluate(() => Object.entries(sessionStorage));
    assert.deepEqual(storage, [["nowww-x402-submitted:synthetic-a:booking-a", "submitted"]]);
    if (verifyStyles) await screenshot(page, `${fixtures.output}/unknown-390-${theme}.png`); assert.deepEqual(errors, []);
    results.push({ test: "lost proof reply locks new signatures across GET and reload; storage contains no payment proof", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function walletGuards(theme) {
  const { context, page, errors, go } = await open(390, theme); let posts = 0;
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, snapshot("PREPARED")); });
    await go(); await approve(page).waitFor(); await page.evaluate(() => { window.walletChain = "0x2105"; }); await approve(page).click();
    await page.getByRole("alert").filter({ hasText: "Select Base Sepolia" }).waitFor(); assert.equal(posts, 0); assert.deepEqual((await page.evaluate(() => window.walletCalls)).map(call => call.method), ["eth_chainId"]);
    await page.evaluate(() => { window.walletChain = "0x14a34"; window.walletReject = true; }); await approve(page).click(); await page.getByRole("alert").filter({ hasText: "Wallet approval was cancelled" }).waitFor();
    assert.equal(posts, 0); assert.equal(await approve(page).isEnabled(), true); assert.deepEqual(await page.evaluate(() => Object.entries(sessionStorage)), []);
    assert.deepEqual(errors, []); results.push({ test: "wrong chain and wallet rejection cannot submit proof or claim payment; no forced network switch", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function invalidAndExpired(theme) {
  const { context, page, errors, go } = await open(390, theme); let row = snapshot("PREPARED"); let posts = 0;
  row.attempt.required.resource.url = "https://example.invalid/api/checkout/x402?bookingId=booking-a";
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, row); });
    await go(); await page.getByRole("alert").filter({ hasText: "does not match this order" }).waitFor(); assert.equal(await approve(page).count(), 0);
    row = snapshot("PREPARED"); row.attempt.expiresAt = new Date(Date.now() - 1000).toISOString(); await read(page).click(); await page.getByText(/payment review has expired/).waitFor(); assert.equal(await approve(page).count(), 0);
    row = snapshot("PREPARED"); row.attempt.requirements = { ...row.attempt.requirements, amount: "2000000" }; await read(page).click(); await page.getByRole("alert").filter({ hasText: "terms could not be verified" }).waitFor(); assert.equal(await approve(page).count(), 0);
    assert.equal(posts, 0); assert.deepEqual(await page.evaluate(() => window.walletCalls), []); assert.deepEqual(errors, []);
    results.push({ test: "cross-origin resource, expiry and changed immutable amount are rejected before signing", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function accountSwitch(theme) {
  const { context, page, errors, go } = await open(390, theme); let posts = 0;
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return route.request().headers()["x-nowww-user-id"] === "synthetic-a" ? json(route, snapshot("PREPARED")) : route.fulfill({ status: 403, contentType: "text/html", body: "Controlled role denial" }); });
    await go(); await approve(page).waitFor(); await page.evaluate(() => { window.holdWallet = true; }); await approve(page).click(); await page.waitForFunction(() => typeof window.releaseWallet === "function");
    await page.evaluate(() => window.x402Fixture.account("synthetic-b")); await page.getByRole("alert").filter({ hasText: "Sign in again" }).waitFor(); await page.evaluate(() => window.releaseWallet());
    assert.equal(posts, 0); assert.equal(await approve(page).count(), 0); assert.equal(await page.getByText(recipient, { exact: true }).count(), 0); assert.deepEqual(errors, []);
    results.push({ test: "account switch during wallet signature retires old terms and cannot submit a predecessor account’s proof", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function noWallet(theme) {
  const { context, page, errors, go } = await open(390, theme, false); let posts = 0;
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, snapshot("PREPARED")); });
    await go(); await page.getByText(/No compatible wallet was detected/).waitFor(); assert.equal(await approve(page).isDisabled(), true); await read(page).click(); assert.equal(posts, 0); assert.deepEqual(errors, []);
    results.push({ test: "wallet unavailable retains accessible order/status alternatives without mutation", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function storageGuard(theme, behavior) {
  const { context, page, errors, go } = await open(390, theme); let posts = 0;
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, snapshot("PREPARED")); });
    await go(); await approve(page).waitFor();
    await page.evaluate(mode => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (this === sessionStorage && key.startsWith("nowww-x402-submitted:")) {
          if (mode === "throw") throw new Error("Controlled storage denial");
          return;
        }
        return original.call(this, key, value);
      };
    }, behavior);
    await approve(page).click(); await page.getByRole("alert").filter({ hasText: "signed payment outcome is unverified" }).waitFor();
    assert.equal(posts, 0); assert.equal(await approve(page).count(), 0); assert.equal((await page.evaluate(() => window.walletCalls)).length, 3);
    await read(page).click(); await page.getByText(/previous action has an unverified outcome/).waitFor(); assert.equal(await approve(page).count(), 0); assert.equal(posts, 0);
    assert.deepEqual(await page.evaluate(() => Object.entries(sessionStorage)), []); assert.deepEqual(errors, []);
    results.push({ test: `recovery-marker ${behavior === "throw" ? "write exception" : "silent write loss"} refuses proof POST and retains read-only state`, width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function changedReviewedAttempt(theme) {
  const { context, page, errors, go } = await open(390, theme); let posts = 0; let row = snapshot("PREPARED");
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, row); });
    await go(); await approve(page).waitFor(); row = { ...row, attempt: { ...row.attempt, id: "synthetic-replacement-attempt" } };
    await read(page).click(); await page.getByRole("alert").filter({ hasText: "terms changed after review" }).waitFor();
    assert.equal(await approve(page).count(), 0); assert.equal(posts, 0); assert.deepEqual(await page.evaluate(() => window.walletCalls), []); assert.deepEqual(errors, []);
    results.push({ test: "a replacement attempt cannot silently replace an already reviewed payment", width: 390, theme, passed: true });
  } finally { await context.close(); }
}
async function walletExpiresWhileOpen(theme) {
  const { context, page, errors, go } = await open(390, theme); let posts = 0; const row = snapshot("PREPARED");
  try {
    await page.route(api, route => { if (route.request().method() !== "GET") posts++; return json(route, row); });
    await go(); await approve(page).waitFor(); await page.evaluate(() => { window.holdWallet = true; });
    await approve(page).click(); await page.waitForFunction(() => typeof window.releaseWallet === "function");
    await page.evaluate(() => { const actualNow = Date.now.bind(Date); Date.now = () => actualNow() + 180000; window.releaseWallet(); });
    await page.getByRole("alert").filter({ hasText: "expired while your wallet was open. No payment proof was submitted" }).waitFor();
    assert.equal(posts, 0); assert.equal(await approve(page).count(), 0); assert.deepEqual(await page.evaluate(() => Object.entries(sessionStorage)), []);
    assert.doesNotMatch(await page.locator("main").innerText(), /previous action has an unverified outcome|signed payment outcome is unverified/);
    assert.equal((await page.evaluate(() => window.walletCalls)).length, 3); assert.deepEqual(errors, []);
    results.push({ test: "held wallet approval crossing expiry never submits a proof or claims unknown funds movement", width: 390, theme, controlledClock: true, passed: true });
  } finally { await context.close(); }
}
try {
  for (const theme of ["light", "dark"]) {
    for (const width of [320, 390, 430, 1280]) await layout(width, theme);
    await explicitWallet(theme); await interruptedPayment(theme); await walletGuards(theme); await invalidAndExpired(theme); await accountSwitch(theme); await noWallet(theme); await storageGuard(theme, "throw"); await storageGuard(theme, "drop"); await changedReviewedAttempt(theme); await walletExpiresWhileOpen(theme);
  }
  assert.deepEqual(manifest(), sourceManifest, "Checked source must remain unchanged during the browser run");
  fixtures.report(results, 28);
  writeFileSync(`${fixtures.output}/source-manifest.json`, JSON.stringify({ recordedAt: new Date().toISOString(), base: base.origin, stylesheetBuildId: verifyStyles ? readFileSync(".next/BUILD_ID", "utf8").trim() : null, stylesVerified: verifyStyles, controlledIdentity: true, controlledWallet: true, controlledHTTP: true, actualComponentSource: true, sourceManifest }, null, 2));
  assert.equal(results.length, 28); console.log(`PASS 28 x402 controlled-source browser groups; styles=${verifyStyles}; no real wallet/provider/settlement/device acceptance`);
} finally { await fixtures.browser.close(); }
