import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { launchFixtures, fixtureContext, json, base } from "./browser-fixtures.mjs";

// Bundle actual React surfaces/hook/basket/store; only Next shell and device boundaries
// are replaced. Test controls exist exclusively in this generated fixture, never the app.
const fixtures = await launchFixtures("noah-account-browser");
const results = [];
const startedAt = new Date().toISOString();
const sourceManifest = Object.fromEntries(["components/agent/agent-order.tsx", "components/home/intent-home.tsx", "components/agent/use-noah.ts", "components/agent/commerce-basket.tsx", "app/order/page.tsx", "lib/store.ts", "lib/noah/privacy.ts", "scripts/verify-noah-account-browser.mjs"].map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const root = fileURLToPath(new URL("../", import.meta.url));
const product = { id: "synthetic-product", name: "Synthetic rice", priceCents: 2500, vendorId: "synthetic-merchant", merchant: "Synthetic merchant", category: "grocery", proposalOnly: false, servedHot: false, priceConfirmed: true };
const compiled = await build({
  stdin: { resolveDir: root, sourcefile: "noah-account-fixture.tsx", loader: "tsx", contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import {AgentOrder} from './components/agent/agent-order'; import {IntentHome} from './components/home/intent-home';
    import OrderPage from './app/order/page'; import {CommerceBasket} from './components/agent/commerce-basket'; import {useSession} from './lib/store';
    const root=createRoot(document.getElementById('root')); let surface=window.__fixtureSurface||'agent'; const product=${JSON.stringify(product)};
    const render=()=>root.render(surface==='order'?<OrderPage/>:surface==='home'?<IntentHome/>:surface==='basket'?<CommerceBasket products={[product]}/>:<AgentOrder/>);
    window.fixture={render:(next)=>{surface=next;render();},account:id=>useSession.getState().setProfile({userId:id,role:'USER',name:'Synthetic '+id,email:id+'@example.test',city:'',location:null}),session:()=>useSession.getState(),locate:()=>new Promise(resolve=>window.fixture.resolveLocation=resolve)};
    window.fixture.account('synthetic-a');if(surface==='order')useSession.setState({cart:[{...product,quantity:1}]});render();` },
  bundle: true, write: false, platform: "browser", format: "iife", outfile: `${fixtures.output}/fixture.js`, jsx: "automatic", logLevel: "silent",
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_MAPBOX_TOKEN": '""' },
  plugins: [{ name: "synthetic-browser-boundaries", setup(builder) {
    builder.onResolve({ filter: /^(next\/link|next\/navigation)$|^@\/components\/(site\/app-shell|marketplace\/catalogue|home\/active-order|agent\/noah-customer-profile|control-room\/control-room-entry)$|^@\/lib\/geolocate$/ }, args => ({ path: args.path, namespace: "fixture" }));
    builder.onResolve({ filter: /^\.\/noah-customer-profile$/ }, () => ({ path: "@/components/agent/noah-customer-profile", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "jsx", resolveDir: root, contents:
      args.path === "next/link" ? `import React from 'react';export default function Link({href,prefetch,...props}){return <a href={href} {...props}/>}`
      : args.path === "next/navigation" ? `export const useSearchParams=()=>new URLSearchParams(location.search);`
      : args.path.endsWith("app-shell") ? `import React from 'react';export const AppShell=({children})=><div>{children}</div>;`
      : args.path.endsWith("catalogue") ? `export const CartSummary=()=>null;`
      : args.path.endsWith("active-order") ? `export const ActiveOrder=()=>null;`
      : args.path.endsWith("noah-customer-profile") ? `export const NoahCustomerProfile=()=>null;`
      : args.path.endsWith("control-room-entry") ? `export const ControlRoomEntry=()=>null;`
      : `export class LocateError extends Error{};export const COARSE_FIX_METRES=2000;export const locateDevice=()=>window.fixture.locate();export const locateMessage=()=>"Synthetic location unavailable";`,
    }));
  } }],
});
const javascript = compiled.outputFiles.find(file => file.path.endsWith(".js")).text;
const css = compiled.outputFiles.find(file => file.path.endsWith(".css"))?.text || "";
const quote = { token: "synthetic-signed-review-token", quote: { id: "synthetic-quote", userId: "synthetic-a", expiresAt: Date.now() + 600000, vendorId: product.vendorId, merchant: product.merchant, type: "GROCERY", fulfillment: "collection", items: [{ productId: product.id, quantity: 1, name: product.name, unitCents: product.priceCents }], totalCents: product.priceCents } };
async function openFixture(surface = "agent", storage = {}, local = {}) {
  const fixture = await fixtureContext(fixtures.browser, 390, "light");
  const { page } = fixture;
  await page.route("**/__noah-fixture.js", route => route.fulfill({ contentType: "text/javascript", body: javascript }));
  await page.route("**/__noah-isolation-fixture*", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><style>${css}</style></head><body><div id="root"></div><script src="/__noah-fixture.js"></script></body></html>` }));
  await fixture.context.addInitScript(({ surface, storage, local }) => { window.__fixtureSurface = surface; for (const [key, value] of Object.entries(storage)) sessionStorage.setItem(key, JSON.stringify(value)); for (const [key, value] of Object.entries(local)) localStorage.setItem(key, JSON.stringify(value)); }, { surface, storage, local });
  await page.goto(new URL("/__noah-isolation-fixture" + (surface === "order" ? "?fulfillment=collection" : ""), base).href);
  await page.waitForFunction(() => !!window.fixture);
  return fixture;
}
async function switchAccount(page) { await page.evaluate(() => window.fixture.account("synthetic-b")); }
async function addBasket(page) {
  await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).click();
  await page.getByLabel("How would you like it?").selectOption("collection");
}
async function reviewBasket(page) {
  await addBasket(page);
  await page.getByRole("button", { name: "Review order", exact: true }).click();
  await page.getByRole("heading", { name: "Review before checkout", exact: true }).waitFor();
  const pay = page.getByRole("button", { name: /^Place order and pay/ });
  assert.match(await pay.innerText(), /R\s*25[,.]00/, "The pay action names the reviewed amount");
  assert.equal(await pay.isDisabled(), true, "Explicit review consent is required");
  await page.getByRole("checkbox").check();
  assert.equal(await pay.isEnabled(), true);
}
try {
  {
    const { context, page, errors } = await openFixture();
    try {
      let release, started, calls = 0;
      const pending = new Promise(resolve => started = resolve);
      await page.route("**/api/agent/order", async route => {
        if (++calls === 2) { started(); await new Promise(resolve => release = resolve); }
        return json(route, { reply: "Synthetic ingredient matches prepared.", products: [product], actions: [], basketIntent: "add", basketItems: [{ productId: product.id, quantity: 2 }] }).catch(() => {});
      });
      await page.getByLabel("Message Noah", { exact: true }).fill("Add rice to my basket");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await page.getByRole("region", { name: "Recipe basket review", exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.fixture.session().cart.map(line => [line.id, line.qty])), [[product.id, 2]]);
      await page.getByLabel("Message Noah", { exact: true }).fill("Add more rice to my basket");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await pending;
      await switchAccount(page);
      assert.deepEqual(await page.evaluate(() => window.fixture.session().cart), []);
      release();
      await page.waitForFunction(() => document.querySelectorAll("[data-noah-message]").length === 0);
      assert.deepEqual(await page.evaluate(() => window.fixture.session().cart), [], "An old account's late answer must not stage ingredients for its replacement");
      assert.equal(await page.getByRole("region", { name: "Recipe basket review", exact: true }).count(), 0);
      assert.deepEqual(errors, []);
      results.push({ test: "Canonical recipe basket clears on account switch and an old account's pending answer cannot stage more ingredients", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture();
    try {
      let release, started;
      const requested = new Promise(resolve => started = resolve);
      await page.route("**/api/agent/order", async route => { started(); await new Promise(resolve => release = resolve); await json(route, { reply: "Synthetic previous-account reply", products: [], actions: [] }).catch(() => {}); });
      await page.getByRole("button", { name: "Preferences", exact: true }).click();
      await page.getByLabel("Budget (optional, ZAR)").fill("350");
      await page.getByLabel("Message Noah", { exact: true }).fill("Synthetic account A question");
      await page.getByRole("button", { name: "Send message", exact: true }).click(); await requested;
      await page.getByLabel("Message Noah", { exact: true }).fill("Private unsent draft A");
      await switchAccount(page);
      await page.waitForFunction(() => document.querySelector('#noah-input').value === '' && !document.querySelector('[data-noah-message]'));
      assert.equal(await page.getByLabel("Budget (optional, ZAR)").count(), 0);
      release();
      await page.getByRole("button", { name: "Preferences", exact: true }).click();
      assert.equal(await page.getByLabel("Budget (optional, ZAR)").inputValue(), "");
      assert.equal(await page.getByText("Synthetic previous-account reply", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Retry this message" }).count(), 0);
      assert.deepEqual(errors, []);
      results.push({ test: "Mounted AgentOrder clears pending history, composer, budget and retry on account switch", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("home");
    try {
      await page.getByRole("button", { name: "Set your location" }).click();
      await page.getByLabel("Where should we look?").fill("Private area draft A");
      await page.getByRole("button", { name: "Use my location" }).click();
      await page.waitForFunction(() => !!window.fixture.resolveLocation);
      await page.locator("#home-intent").fill("Private home draft A");
      await switchAccount(page);
      await page.waitForFunction(() => document.querySelector('#home-intent').value === '');
      await page.evaluate(() => window.fixture.resolveLocation({ lat: -29.8, lng: 31, area: "Old account location", address: "Old account address" }));
      assert.equal(await page.evaluate(() => window.fixture.session().location), null);
      await page.getByRole("button", { name: "Set your location" }).click();
      assert.equal(await page.getByLabel("Where should we look?").inputValue(), "");
      assert.equal(await page.getByText("Old account location", { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
      results.push({ test: "Mounted IntentHome clears drafts and ignores a prior account's late geolocation", passed: true });
    } finally { await context.close(); }
  }
  for (const stage of ["quote", "confirm", "checkout"]) {
    const { context, page, errors } = await openFixture("basket");
    try {
      const calls = []; let release, started; const requested = new Promise(resolve => started = resolve);
      await page.route("**/api/agent/quote", async route => {
        calls.push({ path: "quote", owner: route.request().headers()["x-nowww-user-id"] });
        if (stage === "quote") { started(); await new Promise(resolve => release = resolve); }
        await json(route, quote).catch(() => {});
      });
      await page.route("**/api/agent/confirm", async route => {
        calls.push({ path: "confirm", owner: route.request().headers()["x-nowww-user-id"], body: route.request().postDataJSON() });
        if (stage === "confirm") { started(); await new Promise(resolve => release = resolve); }
        await json(route, { bookingId: "noah_synthetic-quote", paymentStatus: stage === "confirm" ? "PAID" : "UNPAID" }).catch(() => {});
      });
      await page.route("**/api/checkout", async route => {
        calls.push({ path: "checkout", owner: route.request().headers()["x-nowww-user-id"] });
        if (stage === "checkout") { started(); await new Promise(resolve => release = resolve); }
        await json(route, { url: "https://checkout.stripe.com/synthetic-session", provider: "stripe" }).catch(() => {});
      });
      if (stage === "quote") { await addBasket(page); await page.getByRole("button", { name: "Review order", exact: true }).click(); }
      else { await reviewBasket(page); await page.getByRole("button", { name: /^Place order and pay/ }).click(); }
      await requested; await switchAccount(page);
      await page.waitForFunction(() => ![...document.querySelectorAll('h3')].some(el => el.textContent === 'Your basket'));
      release();
      await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).waitFor();
      assert.equal(await page.getByRole("heading", { name: "Review before checkout", exact: true }).count(), 0);
      assert.equal(page.url(), new URL("/__noah-isolation-fixture", base).href, "A late prior-account response cannot navigate");
      assert.ok(calls.every(call => call.owner === "synthetic-a"));
      assert.equal(calls.length, stage === "quote" ? 1 : stage === "confirm" ? 2 : 3, "No follow-on action can run in the new account");
      if (stage !== "quote") assert.deepEqual(calls.find(call => call.path === "confirm").body, { token: quote.token, confirmed: true });
      assert.deepEqual(errors, []);
      results.push({ test: `Account switch clears basket and blocks late ${stage} state/navigation/follow-on writes`, passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0;
      await page.route("**/api/agent/quote", route => json(route, quote));
      await page.route("**/api/agent/confirm", route => { confirmations++; return route.abort("internetdisconnected"); });
      await reviewBasket(page);
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByRole("link", { name: "Check your orders", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: /^Place order and pay/ }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Clear basket", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("heading", { name: "Review before checkout", exact: true }).count(), 1, "Keep the reviewed draft for recovery");
      assert.equal(confirmations, 1);
      assert.deepEqual(errors, []);
      results.push({ test: "Ambiguous confirmation preserves review and directs recovery to Orders without a duplicate action", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket", {
      "noah-basket-draft": [{ ...product, name: "Unowned stale product", priceCents: 1, quantity: 20 }],
      "noah-basket-draft:owner:synthetic-a": { owner: "synthetic-a", items: [{ id: product.id, quantity: 3 }] },
    });
    try {
      await page.getByLabel("Quantity for Synthetic rice").waitFor();
      assert.equal(await page.getByLabel("Quantity for Synthetic rice").inputValue(), "3");
      await page.getByText(/Subtotal.*75/).waitFor();
      assert.equal(await page.getByText("Unowned stale product", { exact: true }).count(), 0);
      await switchAccount(page);
      await page.waitForFunction(() => ![...document.querySelectorAll('h3')].some(el => el.textContent === 'Your basket'));
      assert.equal(await page.evaluate(() => sessionStorage.getItem("noah-basket-draft")), null);
      assert.deepEqual(errors, []);
      results.push({ test: "Owner-scoped draft restores quantities at current catalogue prices; unowned legacy data discarded", passed: true });
    } finally { await context.close(); }
  }
  for (const surface of ["basket", "order"]) {
    const { context, page, errors } = await openFixture(surface);
    try {
      let confirmations = 0, payments = 0;
      const key = "noah-order-recovery:synthetic-a";
      await page.route("**/api/agent/quote", route => json(route, quote));
      await page.route("**/api/agent/confirm", route => { confirmations++; return json(route, { bookingId: "noah_another-quote", paymentStatus: "PAID" }); });
      await page.route("**/api/checkout", route => { payments++; return json(route, {}, 503); });
      if (surface === "basket") { await reviewBasket(page); await page.getByRole("button", { name: /^Place order and pay/ }).click(); }
      else { await page.getByRole("button", { name: "Review the price", exact: true }).click(); await page.getByRole("button", { name: /^Confirm request/ }).click(); }
      await page.getByText(/We couldn’t verify whether the order was created/).waitFor();
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
      assert.equal(confirmations, 1); assert.equal(payments, 0);
      assert.ok(new URL(page.url()).pathname === "/__noah-isolation-fixture", "Mismatched paid booking must not navigate");
      assert.deepEqual(errors, []);
      results.push({ test: `${surface} mismatched successful confirmation retains original reference without checkout or navigation`, passed: true });
    } finally { await context.close(); }
  }
  for (const status of [409, 401, 403]) {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0, quotes = 0;
      const key = "noah-order-recovery:synthetic-a";
      await page.route("**/api/agent/quote", route => { quotes++; return json(route, quote); });
      await page.route("**/api/agent/confirm", route => { confirmations++; return json(route, { error: "Synthetic rejection after an earlier confirmation may have committed.", code: "confirmation_rejected" }, status); });
      await reviewBasket(page);
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByText("We couldn’t verify whether the order was created. Check Orders before trying again.", { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Review order", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: /^Place order and pay/ }).isDisabled(), true);
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
      await page.reload();
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
      assert.equal(confirmations, 1); assert.equal(quotes, 1);
      assert.deepEqual(errors, []);
      results.push({ test: `Basket ${status} rejection retains original confirmation across reload; no fresh quote or duplicate write`, passed: true });
    } finally { await context.close(); }
  }
  for (const status of [409, 401, 403]) {
    const { context, page, errors } = await openFixture("order");
    try {
      let confirmations = 0, quotes = 0, payments = 0;
      const key = "noah-order-recovery:synthetic-a";
      await page.route("**/api/agent/quote", route => { quotes++; return json(route, quote); });
      await page.route("**/api/agent/confirm", route => { confirmations++; return json(route, { error: "Synthetic rejected retry", code: "confirmation_rejected" }, status); });
      await page.route("**/api/checkout", route => { payments++; return json(route, {}, 503); });
      await page.getByRole("button", { name: "Review the price", exact: true }).click();
      await page.getByRole("button", { name: /^Confirm request/ }).click();
      await page.getByText("We couldn’t verify whether the order was created. Check the original order before trying again.", { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Change something", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: /^Confirm request/ }).isDisabled(), true);
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
      await page.reload();
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
      assert.equal(confirmations, 1); assert.equal(quotes, 1); assert.equal(payments, 0);
      assert.deepEqual(errors, []);
      results.push({ test: `Order page ${status} rejection retains original confirmation across reload; no new quote, booking or checkout`, passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0;
      await page.route("**/api/agent/quote", route => json(route, quote));
      await page.route("**/api/agent/confirm", route => { confirmations++; return json(route, { error: "Legacy untyped conflict; outcome unverified" }, 409); });
      await reviewBasket(page);
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByRole("link", { name: "Check your orders", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: /^Place order and pay/ }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Review order", exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("heading", { name: "Review before checkout", exact: true }).count(), 1);
      assert.equal(confirmations, 1);
      assert.deepEqual(errors, []);
      results.push({ test: "Untyped legacy409 remains ambiguous and cannot create a fresh quote or duplicate confirmation", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0, quotes = 0, checks = 0, payments = 0;
      const key = "noah-order-recovery:synthetic-a";
      await page.route("**/api/agent/quote", route => { quotes++; return json(route, quote); });
      await page.route("**/api/agent/confirm", async route => {
        confirmations++;
        assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id }, "Persist only quoteId before confirmation leaves the browser");
        return route.abort("internetdisconnected");
      });
      await page.route("**/api/checkout", route => { payments++; return json(route, { error: "No payment should be attempted" }, 400); });
      await page.route("**/api/bookings/noah_synthetic-quote", route => {
        checks++;
        if (checks === 1) return json(route, { error: "Not found yet" }, 404);
        if (checks === 2) return json(route, { booking: { id: "noah_wrong-id", userId: "synthetic-a", status: "PENDING" } });
        return json(route, { booking: { id: "noah_synthetic-quote", userId: "synthetic-a", status: "PENDING", paymentStatus: "UNPAID" } });
      });
      await reviewBasket(page);
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      await page.reload();
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).isDisabled(), true);
      for (let i = 0; i < 2; i++) {
        await page.getByRole("button", { name: "Check original order", exact: true }).click();
        await page.getByText("The original order could not be verified yet. Check Orders or try this check again. No new confirmation was sent.", { exact: true }).waitFor();
        assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: quote.quote.id });
        assert.equal(await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).isDisabled(), true);
      }
      await page.getByRole("button", { name: "Check original order", exact: true }).click();
      await page.getByRole("link", { name: "View original order", exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "View original order", exact: true }).getAttribute("href"), "/track/noah_synthetic-quote");
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      assert.equal(confirmations, 1); assert.equal(quotes, 1); assert.equal(payments, 0);
      assert.deepEqual(errors, []);
      results.push({ test: "Recovery marker precedes confirm and survives reload;404/wrongid remain locked; exact own booking unlocks tracking without payment", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket", {}, { "noah-order-recovery:synthetic-a": { quoteId: "synthetic-prior-quote" } });
    try {
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      await switchAccount(page);
      await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).isEnabled(), true);
      assert.equal(await page.getByRole("button", { name: "Check original order", exact: true }).count(), 0);
      await page.evaluate(() => window.fixture.account("synthetic-a"));
      await page.getByRole("button", { name: "Check original order", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Add Synthetic rice", exact: true }).isDisabled(), true);
      assert.deepEqual(errors, []);
      results.push({ test: "Recovery marker is isolated per owner and returns when its original account returns", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0;
      await page.route("**/api/agent/quote", route => json(route, quote));
      await page.route("**/api/agent/confirm", route => { confirmations++; return json(route, { bookingId: "unexpected-write" }); });
      await reviewBasket(page);
      await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function(key, value) { if (key.startsWith("noah-order-recovery:")) throw new DOMException("Synthetic storage failure", "QuotaExceededError"); return set.call(this, key, value); }; });
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByText("Checkout has not started: this browser could not save a recovery reference. Enable browser storage and reload before trying again.", { exact: true }).waitFor();
      assert.equal(confirmations, 0);
      assert.equal(await page.getByRole("button", { name: /^Place order and pay/ }).isDisabled(), true);
      assert.deepEqual(errors, []);
      results.push({ test: "Unavailable recovery storage fails closed before any confirmation request", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await openFixture("basket");
    try {
      let confirmations = 0;
      const key = "noah-order-recovery:synthetic-a";
      await page.route("**/api/agent/quote", route => json(route, quote));
      await page.route("**/api/agent/confirm", async route => {
        confirmations++;
        // Model a replacement arriving before its cross-tab storage event.
        await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ quoteId: "synthetic-replacement-quote" })), key);
        return json(route, { error: "Original quote rejected", code: "confirmation_rejected" }, 409);
      });
      await reviewBasket(page);
      await page.getByRole("button", { name: /^Place order and pay/ }).click();
      await page.getByText("We couldn’t verify whether the order was created. Check Orders before trying again.", { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), { quoteId: "synthetic-replacement-quote" });
      assert.equal(await page.getByRole("button", { name: /^Place order and pay/ }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Review order", exact: true }).isDisabled(), true);
      assert.equal(confirmations, 1);
      assert.deepEqual(errors, []);
      results.push({ test: "A replaced recovery quote cannot be cleared by the original confirmation response", passed: true });
    } finally { await context.close(); }
  }
} finally {
  await fixtures.browser.close();
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, actualComponents: ["AgentOrder", "IntentHome", "useNoah", "CommerceBasket", "OrderPage", "useSession"], mockedBoundaries: ["Next shell/navigation", "cart summary", "device geolocation", "optional profile, active-order and Control Room widgets"], startedAt, finishedAt: new Date().toISOString(), sourceManifest, expectedChecks: 21, complete: results.length === 21, results }, null, 2));
}
assert.equal(results.length, 21);
console.log(`PASS ${results.length} mounted Noah account-isolation browser groups; evidence ${fixtures.output}`);
