import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout, screenshot } from "./browser-fixtures.mjs";

// Actual CheckoutButton, Zustand store, theme and CSS; HTTP/account/provider I/O
// are synthetic. This proves browser recovery behavior, not payment acceptance.
const fixtures = await launchFixtures("checkout-recovery-browser");
const results = [];
const root = fileURLToPath(new URL("../", import.meta.url));
const paths = ["components/pay/checkout-button.tsx", "lib/store.ts", "lib/checkout-url.ts", "scripts/verify-checkout-recovery-browser.mjs"];
const sourceManifest = Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const bundle = await build({ stdin: { resolveDir: root, sourcefile: "checkout-recovery-fixture.tsx", loader: "tsx", contents: `
  import React,{useState}from'react';import{createRoot}from'react-dom/client';
  import{CheckoutButton}from'./components/pay/checkout-button';import{ThemeProvider}from'./components/theme/theme-provider';import{useSession}from'./lib/store';
  window.fixture={account:id=>useSession.getState().setProfile({userId:id,email:id+'@example.test',role:'USER',name:id})};window.fixture.account('synthetic-a');
  function Fixture(){const[id,setId]=useState('booking-a');window.fixture.booking=setId;return<ThemeProvider><main id="main-content" style={{maxWidth:480,margin:'auto',padding:24}}><h1>Review your payment</h1><p>R 100.00 · Synthetic order</p><CheckoutButton bookingId={id}/></main></ThemeProvider>};
  createRoot(document.getElementById('fixture-root')).render(<Fixture/>);` }, bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"' } });
const javascript = bundle.outputFiles[0].text;
let styles;
async function open(width, theme) {
  const fixture = await fixtureContext(fixtures.browser, width, theme);
  if (!styles) { const response = await fixture.page.request.get(new URL("/agent", base).href); assert.equal(response.status(), 200); styles = [...(await response.text()).matchAll(/<link[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[0]).join(""); assert.ok(styles); }
  await fixture.page.route("**/__checkout-recovery.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await fixture.page.route("**/__checkout-recovery", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en" data-theme="${theme}"><head>${styles}</head><body><div id="fixture-root"></div><script src="/__checkout-recovery.js"></script></body></html>` }));
  return { ...fixture, go: () => fixture.page.goto(new URL("/__checkout-recovery", base).href) };
}
const options = provider => ({ available: [provider], provider, providerLocked: true, scope: "booking", mode: "test", currency: "zar" });
const unknown = "Connection lost. Check this order’s payment status before trying again. Payment may still be processing.";
async function failureRecovery(width, theme) {
  const fixture = await open(width, theme); const { page, context, errors } = fixture;
  const posts = []; let mode = "network";
  try {
    await page.route("**/api/checkout?*", route => { assert.equal(new URL(route.request().url()).searchParams.get("bookingId"), "booking-a"); assert.equal(route.request().headers()["x-nowww-user-id"], "synthetic-a"); return json(route, options("stripe")); });
    await page.route("**/api/checkout", route => {
      posts.push(route.request().postDataJSON());
      if (mode === "network") return route.abort("internetdisconnected");
      if (mode === "html") return route.fulfill({ status: 502, contentType: "text/html", body: "<html>Controlled proxy failure</html>" });
      if (mode === "partial") return route.fulfill({ contentType: "application/json", body: '{"provider":"stripe","url":' });
      return json(route, { error: "Original payment is still being checked; open Orders." }, 409);
    });
    await fixture.go();
    const button = page.getByRole("button", { name: "Continue to secure payment", exact: true });
    await button.waitFor(); assert.equal(await button.isEnabled(), true);
    for (mode of ["network", "html", "partial"]) {
      await button.click(); await page.getByRole("alert").filter({ hasText: unknown }).waitFor();
      assert.equal(await button.isEnabled(), true);
      assert.doesNotMatch(await page.locator("main").innerText(), /Nothing has been charged|SyntaxError|Unexpected token/);
    }
    await screenshot(page, `${fixtures.output}/uncertain-${width}-${theme}.png`);
    mode = "recover"; await button.click(); await page.getByRole("alert").filter({ hasText: "Original payment is still being checked; open Orders." }).waitFor();
    assert.equal(posts.length, 4); for (const body of posts) assert.deepEqual(body, { bookingId: "booking-a", provider: "stripe" });
    await checkThemeLayout(page, theme); assert.deepEqual(errors, []);
    results.push({ test: "owned retry; network, HTML and partial JSON remain unknown; same owned provider on all four explicit attempts", width, theme, passed: true });
  } finally { await context.close(); }
}
async function lateOptions(theme, kind) {
  const fixture = await open(390, theme); const { page, context, errors } = fixture;
  const posts = []; let release; let held = false; let markHeld;
  const heldRequest = new Promise(resolve => { markHeld = resolve; });
  try {
    await page.route("**/api/checkout?*", async route => {
      const booking = new URL(route.request().url()).searchParams.get("bookingId");
      const actor = route.request().headers()["x-nowww-user-id"];
      if (!held) { held = true; markHeld(); await new Promise(resolve => { release = resolve; }); try { await json(route, options("stripe")); } catch { /* The obsolete read may be aborted. */ } return; }
      assert.equal(kind === "account" ? actor : booking, kind === "account" ? "synthetic-b" : "booking-b");
      return json(route, options("paystack"));
    });
    await page.route("**/api/checkout", route => { posts.push({ body: route.request().postDataJSON(), actor: route.request().headers()["x-nowww-user-id"] }); return json(route, { error: "Controlled original-provider check" }, 409); });
    await fixture.go(); await page.getByRole("button", { name: "Checking payment options…", exact: true }).waitFor();
    await heldRequest;
    await page.evaluate(kind => kind === "account" ? window.fixture.account("synthetic-b") : window.fixture.booking("booking-b"), kind);
    const button = page.getByRole("button", { name: "Continue to secure payment", exact: true }); await button.waitFor();
    release(); await button.click(); await page.getByRole("alert").filter({ hasText: "Controlled original-provider check" }).waitFor();
    assert.deepEqual(posts, [{ body: { bookingId: kind === "booking" ? "booking-b" : "booking-a", provider: "paystack" }, actor: kind === "account" ? "synthetic-b" : "synthetic-a" }]);
    assert.deepEqual(errors, []); results.push({ test: `${kind} change ignores stale original-account options`, width: 390, theme, passed: true });
  } finally { release?.(); await context.close(); }
}
async function lateHandoff(theme) {
  const fixture = await open(390, theme); const { page, context, errors } = fixture;
  let release; let markHeld; const heldRequest = new Promise(resolve => { markHeld = resolve; }); const external = [];
  page.on("request", request => { if (new URL(request.url()).origin !== base.origin) external.push(request.url()); });
  try {
    await page.route("**/api/checkout?*", route => json(route, options(route.request().headers()["x-nowww-user-id"] === "synthetic-a" ? "stripe" : "paystack")));
    await page.route("**/api/checkout", async route => { markHeld(); await new Promise(resolve => { release = resolve; }); return json(route, { provider: "stripe", url: "https://checkout.stripe.com/obsolete-account" }); });
    await fixture.go(); await page.getByRole("button", { name: "Continue to secure payment", exact: true }).click();
    await page.getByRole("button", { name: "Opening secure checkout…", exact: true }).waitFor();
    await heldRequest;
    await page.evaluate(() => window.fixture.account("synthetic-b"));
    await page.getByRole("button", { name: "Continue to secure payment", exact: true }).waitFor();
    const delivered = page.waitForResponse(response => new URL(response.url()).pathname === "/api/checkout" && response.request().method() === "POST");
    release(); await delivered;
    // Let the actual component process the completed body without a fixed wait.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(external, []); assert.equal(new URL(page.url()).pathname, "/__checkout-recovery");
    assert.equal(await page.getByRole("button", { name: "Continue to secure payment", exact: true }).isEnabled(), true); assert.deepEqual(errors, []);
    results.push({ test: "account change ignores late chargeable checkout navigation", width: 390, theme, passed: true });
  } finally { release?.(); await context.close(); }
}
try {
  for (const theme of ["light", "dark"]) {
    for (const width of [320, 390, 430, 1280]) await failureRecovery(width, theme);
    await lateOptions(theme, "account"); await lateOptions(theme, "booking"); await lateHandoff(theme);
  }
  assert.equal(results.length, 14);
} finally {
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, sourceManifest, expectedChecks: 14, complete: results.length === 14, results }, null, 2));
  await fixtures.browser.close();
}
console.log(`Checkout recovery browser: ${results.length}/14 groups passed.`);
