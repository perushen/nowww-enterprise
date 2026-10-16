import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { launchFixtures, fixtureContext, json, base, checkThemeLayout } from "./browser-fixtures.mjs";

// Actual Next page, conversation hook and persisted canonical cart. Provider
// replies are controlled synthetic fixtures; these checks do not prove Gemini.
const fixtures = await launchFixtures("noah-recipe-basket-browser");
const results = [];
const startedAt = new Date().toISOString();
const sourceManifest = Object.fromEntries(["components/agent/use-noah.ts", "components/agent/noah-recipe-card.tsx", "components/agent/noah-thread.tsx", "components/agent/noah-response-cards.tsx", "components/agent/noah-conversation.module.css", "lib/store.ts", "lib/noah-context.ts", "scripts/verify-noah-recipe-basket-browser.mjs"].map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const products = [
  { id: "synthetic-flour", name: "Flour 1kg", priceCents: 2400, vendorId: "synthetic-kitchen", merchant: "Synthetic kitchen", category: "grocery", proposalOnly: false, servedHot: false, priceConfirmed: true },
  { id: "synthetic-eggs", name: "Eggs 6 pack", priceCents: 2800, vendorId: "synthetic-kitchen", merchant: "Synthetic kitchen", category: "grocery", proposalOnly: false, servedHot: false, priceConfirmed: true },
];
const recipe = { title: "Spinach pancakes", servings: 6, ingredients: [{ name: "Flour", amount: 600, unit: "g" }, { name: "Eggs", amount: 6, unit: "" }, { name: "Spinach", amount: 300, unit: "g" }], steps: ["Mix the batter, then fold in the prepared spinach.", "Cook in a lightly oiled pan, turning until cooked through."], missingIngredients: ["Spinach"] };
const proposal = { reply: "Here is a spinach pancake recipe for six. Two ingredients have catalogue matches; spinach is still missing.", recipe, products, actions: [] };
const stage = { ...proposal, reply: "I matched two ingredients for your basket. Review the missing spinach before checkout.", basketIntent: "add", basketItems: [{ productId: products[0].id, quantity: 1 }, { productId: products[1].id, quantity: 1 }] };
async function send(page, text) { await page.getByLabel("Message Noah", { exact: true }).fill(text); await page.getByLabel("Message Noah", { exact: true }).press("Enter"); }
async function cart(page) { return page.evaluate(() => JSON.parse(localStorage.getItem("nowww-session-v2") || '{"state":{"cart":[]}}').state.cart); }

try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const requests = [], writes = [];
      page.on("request", request => { if (/\/api\/(?:agent\/(?:quote|confirm)|checkout|bookings)/.test(new URL(request.url()).pathname) && request.method() !== "GET") writes.push(request.url()); });
      await page.route("**/api/agent/order", route => {
        const data = route.request().postDataJSON(); requests.push(data);
        return json(route, requests.length === 1 ? { reply: "Hi! What would you like to talk about?", products: [], actions: [] } : requests.length === 2 ? proposal : requests.length === 3 ? stage : { reply: "You can change quantities in your basket. No order has been placed.", products: [], actions: [] });
      });
      await page.goto(new URL("/agent", base).href);
      await send(page, "Hi Noah");
      await page.getByText("Hi! What would you like to talk about?", { exact: true }).waitFor();
      await send(page, "Give me a spinach pancake recipe for six guests");
      await page.getByRole("region", { name: "Recipe: Spinach pancakes" }).waitFor();
      assert.deepEqual(await cart(page), [], "Asking for a recipe cannot add to the basket");
      await page.getByRole("heading", { name: "Spinach pancakes", exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${fixtures.output}/recipe-${width}-${theme}.png` });
      await page.getByRole("button", { name: "Add ingredients to my basket", exact: true }).click();
      const basket = page.getByRole("region", { name: "Recipe basket review", exact: true });
      await basket.waitFor();
      assert.deepEqual((await cart(page)).map(line => [line.id, line.qty]), [[products[0].id, 1], [products[1].id, 1]]);
      assert.ok(requests[2].conversation.some(turn => turn.role === "assistant" && turn.content.includes("Spinach pancakes")), "Add those references carry the assistant recipe, not just previous user text");
      await basket.getByLabel("Basket quantity for Flour 1kg", { exact: true }).fill("2");
      assert.equal((await cart(page)).find(line => line.id === products[0].id).qty, 2);
      await send(page, "Can I still change quantities?");
      await page.getByText("You can change quantities in your basket. No order has been placed.", { exact: true }).waitFor();
      assert.deepEqual((await cart(page)).map(line => [line.id, line.qty]), [[products[0].id, 2], [products[1].id, 1]], "A subsequent render cannot add the recipe again");
      await basket.getByLabel("Remove Eggs 6 pack from basket", { exact: true }).click();
      assert.deepEqual((await cart(page)).map(line => [line.id, line.qty]), [[products[0].id, 2]]);
      assert.equal(await basket.getByRole("link", { name: "Review basket and delivery", exact: true }).getAttribute("href"), "/order");
      assert.equal(await page.getByRole("button", { name: "Review order", exact: true }).count(), 0, "Do not present a second independent Noah checkout basket");
      await basket.scrollIntoViewIfNeeded();
      await checkThemeLayout(page, theme);
      await page.screenshot({ path: `${fixtures.output}/recipe-basket-${width}-${theme}.png` });
      assert.deepEqual(writes, [], "Recipe planning and basket staging must never create a booking or payment");
      assert.deepEqual(errors, []);
      results.push({ test: "conversation → recipe for six → explicit add → canonical editable cart, no duplicate on rerender or transaction write", width, theme, passed: true });
    } finally { await context.close(); }
  }
  for (const blockedBy of ["merchant", "proposal", "network_retry"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light");
    try {
      const existing = blockedBy === "merchant" ? [{ id: "existing", name: "Existing basket item", price: 15, qty: 2, vendorId: "another-merchant", vendor: "Existing merchant", category: "grocery" }] : [];
      await context.addInitScript(existing => localStorage.setItem("nowww-session-v2", JSON.stringify({ state: { userId: "", cart: existing }, version: 0 })), existing);
      let calls = 0;
      await page.route("**/api/agent/order", route => { calls++; return blockedBy === "network_retry" && calls === 1 ? route.abort("internetdisconnected") : json(route, blockedBy === "proposal" ? { ...stage, products: products.map(product => ({ ...product, proposalOnly: true })) } : stage); });
      await page.goto(new URL("/agent", base).href);
      await send(page, "Add the ingredients for spinach pancakes for six to my basket");
      if (blockedBy === "network_retry") {
        await page.getByRole("button", { name: "Try again", exact: true }).click();
        await page.getByRole("region", { name: "Recipe basket review", exact: true }).waitFor();
        assert.equal(calls, 2); assert.equal(await page.locator(".message-user").count(), 1);
        assert.deepEqual((await cart(page)).map(line => line.qty), [1, 1], "A retry stages once");
      } else {
        await page.getByRole("region", { name: "Recipe basket review", exact: true }).waitFor();
        assert.deepEqual(await cart(page), existing, "A blocked ingredient batch cannot alter existing items or partially add");
      }
      assert.deepEqual(errors, []);
      results.push({ test: `Atomic basket staging boundary: ${blockedBy}`, passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "dark");
    try {
      await context.addInitScript(() => { window.__groundingExecuted = false; addEventListener("message", event => { if (event.data === "provider-html-executed") window.__groundingExecuted = true; }); });
      await page.route("**/api/agent/order", route => json(route, { reply: "Here are the sourced search results.", products: [], actions: [], research: { status: "verified", kind: "general", cards: [{ id: "history", kind: "public_research", title: "History of Umkomaas", text: "A sourced public history result.", orderEligibility: { status: "unavailable", reason: "Ordering unavailable" }, uncertainty: [] }], sources: [], searchSuggestionsHtml: '<div>Google Search suggestions <a href="https://www.google.com/search?q=Umkomaas" target="_blank">Umkomaas history</a></div><script>parent.postMessage("provider-html-executed","*")</script>' } }));
      await page.goto(new URL("/agent", base).href); await send(page, "Search the web for the history of Umkomaas");
      const iframe = page.getByTitle("Google Search suggestions", { exact: true }); await iframe.waitFor();
      assert.equal(await iframe.getAttribute("sandbox"), "allow-popups allow-popups-to-escape-sandbox");
      assert.equal(await iframe.getAttribute("referrerpolicy"), "no-referrer");
      await page.frameLocator('iframe[title="Google Search suggestions"]').getByRole("link", { name: "Umkomaas history" }).waitFor();
      assert.equal(await page.evaluate(() => window.__groundingExecuted), false);
      assert.equal(await page.getByText("Ordering unavailable", { exact: true }).count(), 0, "A history result must not look like a failed commerce search");
      assert.deepEqual(errors, []);
      results.push({ test: "Provider Search suggestions visible in script-free isolated frame; public research has no irrelevant ordering notice", passed: true });
    } finally { await context.close(); }
  }
} finally {
  await fixtures.browser.close();
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, actualBoundaries: ["Next page", "React conversation hook", "persisted app basket"], mockedBoundaries: ["AI response", "auth/profile", "notifications"], startedAt, finishedAt: new Date().toISOString(), sourceManifest, expectedChecks: 8, complete: results.length === 8, results }, null, 2));
}
assert.equal(results.length, 8);
console.log(`PASS ${results.length} Noah recipe/basket browser groups; evidence ${fixtures.output}`);
