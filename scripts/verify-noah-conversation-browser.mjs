import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { launchFixtures, fixtureContext, json, base, checkThemeLayout } from "./browser-fixtures.mjs";

// Explicit loopback-only synthetic fixtures: no production actors, data or providers.
const fixtures = await launchFixtures("noah-conversation-browser");
const results = [];
const startedAt = new Date().toISOString();
const sourceManifest = Object.fromEntries(["components/agent/agent-order.tsx", "components/home/intent-home.tsx", "components/agent/use-noah.ts", "lib/noah/privacy.ts", "lib/noah-context.ts", "components/agent/use-noah-scroll.ts", "components/agent/use-noah-composer.ts", "components/agent/noah-thread.tsx", "components/agent/noah-memory-controls.tsx", "components/agent/noah-customer-profile.tsx", "components/agent/noah-response-cards.tsx", "components/agent/noah-composer-controls.tsx", "components/agent/noah-conversation.module.css", "components/agent/commerce-basket.tsx", "scripts/verify-noah-conversation-browser.mjs"].map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const source = { title: "Synthetic branch hours", url: "https://branch.example.test/hours", retrievedAt: "2026-10-16T08:00:00.000Z", asOf: null, uncertainty: ["Synthetic browser fixture; no live branch was checked."] };
const research = {
  status: "partial", kind: "open_now", reply: "Synthetic branch information, with opening hours kept separate from ordering availability.", providerState: "disabled", checked: false,
  cards: Array.from({ length: 6 }, (_, i) => ({ id: `branch-${i}`, kind: "branch", title: `Synthetic branch ${i + 1}`, area: "Durban", text: "Hours are unknown until a reliable current branch schedule is available.", openingHours: { status: "unknown", reason: "No current branch schedule is available.", localDate: "2026-10-16", timeZone: "Africa/Johannesburg", uncertainty: source.uncertainty }, orderEligibility: { status: "unavailable", reason: "NOWWW ordering is unavailable for this synthetic listing." }, sourceUrl: source.url, retrievedAt: source.retrievedAt, asOf: null, uncertainty: source.uncertainty, nextAction: { label: "View source", url: source.url } })), sources: [source],
};
const taskState = { version: 1, revision: 1, intent: "research", language: "en", status: "waiting_input", summary: "Check opening hours in Durban", constraints: {}, location: { area: "Durban" }, items: [], pantry: [], excludedIngredients: [], unresolvedInputs: [{ key: "branch", prompt: "Which branch should I check?" }], draftActions: [], approvals: [], results: [] };
const answer = { reply: research.reply, actions: [], products: [], research, taskState };
const stable = page => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== "running" || a.effect.getTiming().iterations === Infinity));
async function send(page, value, selector = "#noah-input") { await page.locator(selector).fill(value); await page.locator(selector).press("Enter"); }
async function scrollPosition(page) { return page.locator(".conversation-scroll").evaluate(el => el.scrollTop); }

try {
  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      const requests = [];
      await page.route("**/api/agent/order", route => { requests.push(route.request().postDataJSON()); return json(route, answer); });
      await page.goto(new URL("/agent", base).href);
      await page.getByLabel("Message Noah", { exact: true }).waitFor();
      await send(page, "What’s open now in Durban?");
      await page.getByRole("heading", { name: "Synthetic branch 1", exact: true }).waitFor();
      assert.equal(await page.getByText("Hours unknown", { exact: true }).count(), 6);
      assert.equal(await page.getByText("NOWWW ordering is unavailable for this synthetic listing.", { exact: true }).count(), 6);
      const summary = page.locator(".conversation-scroll article details summary").first();
      await summary.focus(); await page.keyboard.press("Enter");
      assert.equal(await page.locator(".conversation-scroll article details").first().getAttribute("open"), "");
      await page.getByText("Source publication time unverified", { exact: false }).first().waitFor();
      await page.getByText("Source publication time unverified", { exact: false }).first().scrollIntoViewIfNeeded();
      await stable(page);
      await page.screenshot({ path: `${fixtures.output}/01a-sources-${width}-${theme}.png`, fullPage: true });
      assert.equal(await page.locator('a[href="https://branch.example.test/hours"]').first().getAttribute("rel"), "noopener noreferrer");
      await checkThemeLayout(page, theme);
      await page.locator(".conversation-scroll").evaluate(el => { el.scrollTop = 120; el.dispatchEvent(new Event("scroll")); });
      const before = await scrollPosition(page);
      await send(page, "Which branch has verified hours?");
      await page.waitForFunction(() => document.querySelectorAll('[data-noah-message]').length === 4);
      await page.getByRole("button", { name: "Read Noah’s latest reply" }).waitFor();
      assert.ok(Math.abs((await scrollPosition(page)) - before) <= 2, "A new turn must preserve the reader's scroll position");
      // Collapsing an evidence card must not invoke a message-follow jump.
      const details = page.locator(".conversation-scroll article details").first();
      await details.locator("summary").focus();
      const beforeToggle = await scrollPosition(page);
      await page.keyboard.press("Enter");
      assert.ok(Math.abs((await scrollPosition(page)) - beforeToggle) <= 2, "Card expansion/collapse must preserve the reading position");
      await page.getByRole("button", { name: "Read Noah’s latest reply" }).click();
      await page.waitForFunction(() => ![...document.querySelectorAll('button')].some(el => el.textContent.includes('Read Noah’s latest reply')));
      await stable(page);
      await page.screenshot({ path: `${fixtures.output}/01-research-${width}-${theme}.png`, fullPage: true });
      // Resize approximates the visual viewport loss from a keyboard; actual OS keyboard is not emulated.
      await page.locator("#noah-input").focus();
      await page.setViewportSize({ width, height: 540 });
      const box = await page.locator("#noah-input").boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height < 540, "Composer remains visible in a shorter viewport");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.screenshot({ path: `${fixtures.output}/02-short-viewport-${width}-${theme}.png`, fullPage: true });
      assert.equal(requests.length, 2);
      assert.deepEqual(errors, []);
      results.push({ test: "research, sources, keyboard details, scroll preservation, viewport", width, theme, passed: true });
    } finally { await context.close(); }
  }

  for (const width of [390, 1280]) for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      let hold = false, release;
      await page.route("**/api/agent/order", async route => {
        if (hold) await new Promise(resolve => release = resolve);
        await json(route, { ...answer, research: { ...research, cards: research.cards.slice(0, 1) } }).catch(() => {});
      });
      await page.goto(new URL("/", base).href);
      await send(page, "What's open now in Durban?", "#home-intent");
      await page.getByRole("heading", { name: "Synthetic branch 1", exact: true }).waitFor();
      await checkThemeLayout(page, theme);
      await stable(page);
      if (width === 390) {
        const geometry = await page.evaluate(() => ({ composer: document.querySelector('.intent-composer').getBoundingClientRect().toJSON(), dock: document.querySelector('.dock-float').getBoundingClientRect().toJSON() }));
        assert.ok(geometry.composer.y >= 0 && geometry.composer.bottom <= geometry.dock.y, "Home composer must remain above the mobile dock after a reply");
        await page.setViewportSize({ width, height: 540 });
        const short = await page.evaluate(() => ({ composer: document.querySelector('.intent-composer').getBoundingClientRect().toJSON(), dock: document.querySelector('.dock-float').getBoundingClientRect().toJSON() }));
        assert.ok(short.composer.y >= 0 && short.composer.bottom <= short.dock.y, "Home composer must remain above the dock in a short viewport");
        await page.screenshot({ path: `${fixtures.output}/03a-home-short-${width}-${theme}.png` });
        await page.setViewportSize({ width, height: 900 });
      }
      await page.screenshot({ path: `${fixtures.output}/03-home-${width}-${theme}.png` });
      hold = true;
      await send(page, "A slow follow-up", "#home-intent");
      await page.getByRole("button", { name: "Stop waiting for reply" }).waitFor();
      await page.locator("#home-intent").fill("Keep this home draft");
      await page.locator("#home-intent").press("Enter");
      assert.equal(await page.locator("#home-intent").inputValue(), "Keep this home draft");
      await page.getByRole("button", { name: "Stop waiting for reply" }).click();
      await page.getByRole("button", { name: "Retry this message" }).waitFor();
      assert.equal(await page.locator(".message-user").count(), 2, "Stopping cannot submit the unsent draft");
      if (release) release();
      assert.deepEqual(errors, []);
      results.push({ test: "home conversation parity, theme, pending draft preservation and stop", width, theme, passed: true });
    } finally { await context.close(); }
  }

  // A real pending fetch is held behind a fixture gate, then released late.
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light");
    try {
      const pending = [];
      await page.route("**/api/agent/order", async route => { await new Promise(resolve => pending.push(resolve)); await json(route, { reply: "Synthetic late reply", actions: [], products: [] }).catch(() => {}); });
      await page.goto(new URL("/agent", base).href);
      await send(page, "First slow question");
      await page.getByRole("button", { name: "Stop waiting for reply" }).waitFor();
      await page.locator("#noah-input").fill("Keep this draft while Noah is busy");
      await page.locator("#noah-input").press("Enter");
      assert.equal(await page.locator("#noah-input").inputValue(), "Keep this draft while Noah is busy");
      await page.getByRole("button", { name: "Stop waiting for reply" }).click();
      await page.getByRole("button", { name: "Retry this message" }).waitFor();
      assert.equal(await page.locator("[data-noah-message]").count(), 1);
      pending.shift()();
      await page.getByRole("button", { name: "Retry this message" }).click();
      await page.getByRole("button", { name: "Stop waiting for reply" }).waitFor();
      assert.equal(await page.locator("[data-noah-message]").count(), 1, "Retry must not duplicate the user message");
      await page.waitForFunction(() => !!document.querySelector('[data-noah-message]'));
      await page.getByRole("button", { name: "Stop waiting for reply" }).click();
      while (pending.length) pending.shift()();
      assert.equal(await page.getByText("Synthetic late reply", { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
      results.push({ test: "pending send preserves draft, stop, safe retry, late reply ignored", passed: true });
    } finally { await context.close(); }
  }

  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "dark");
    try {
      let calls = 0;
      await page.route("**/api/agent/order", route => ++calls === 1 ? route.abort("internetdisconnected") : json(route, { reply: "Synthetic recovered reply", actions: [], products: [] }));
      await page.goto(new URL("/agent", base).href);
      await send(page, "Recover this question");
      await page.getByRole("button", { name: "Try again", exact: true }).waitFor();
      await page.getByRole("button", { name: "Try again", exact: true }).click();
      await page.getByText("Synthetic recovered reply", { exact: true }).waitFor();
      assert.equal(await page.locator(".message-user").count(), 1);
      assert.equal(calls, 2);
      await stable(page);
      await page.screenshot({ path: `${fixtures.output}/04-recovered-390-dark.png`, fullPage: true });
      assert.deepEqual(errors, []);
      results.push({ test: "connection failure recovery without duplicate user turn", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light");
    try {
      const requests = [], quotes = [];
      const numericProduct = { id: "1234567890123", name: "Synthetic numeric SKU", priceCents: 500, vendorId: "synthetic-merchant", merchant: "Synthetic merchant", category: "grocery", proposalOnly: false, servedHot: false, priceConfirmed: true };
      await page.route("**/api/agent/order", route => { requests.push(route.request().postDataJSON()); return json(route, { reply: "Synthetic privacy-safe response", products: [numericProduct], actions: [] }); });
      await page.route("**/api/agent/quote", route => { quotes.push(route.request().postDataJSON()); return json(route, { error: "Synthetic quote fixture; no action performed" }, 400); });
      await page.goto(new URL("/agent", base).href);
      await send(page, "My card number is 4242 4242 4242 4242 and password is synthetic-secret");
      await page.getByText("Synthetic privacy-safe response", { exact: true }).waitFor();
      const transcript = await page.locator('[role="log"]').innerText();
      assert.doesNotMatch(transcript, /4242|synthetic-secret/);
      assert.match(transcript, /removed/);
      assert.doesNotMatch(JSON.stringify(requests), /4242|synthetic-secret/);
      await send(page, "Continue with SKU 1234567890123");
      await page.waitForFunction(() => document.querySelectorAll('.message-agent').length === 2);
      assert.doesNotMatch(requests[1].message, /1234567890123/);
      await page.getByRole("button", { name: "Add Synthetic numeric SKU", exact: true }).click();
      await page.getByLabel("How would you like it?").selectOption("collection");
      await page.getByRole("button", { name: "Review order", exact: true }).click();
      await page.getByText("Synthetic quote fixture; no action performed", { exact: true }).waitFor();
      assert.equal(quotes[0].items[0].productId, numericProduct.id, "Structured product IDs remain unchanged");
      assert.doesNotMatch(JSON.stringify(requests[1].history), /4242|synthetic-secret/);
      assert.deepEqual(errors, []);
      results.push({ test: "PAN and credential redaction before display, history and transport; structured numeric SKU identifiers retained", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light", "USER");
    try {
      const memoryRequests = [];
      await page.route("**/api/noah/preferences", route => {
        memoryRequests.push(route.request().method());
        return json(route, { customerId: "synthetic-browser-user", profile: { version: 1, enabled: true, offersConsent: false, consentAt: "2026-10-15T10:00:00.000Z", updatedAt: "2026-10-15T10:00:00.000Z", answers: { household: 4 }, skipped: [] } });
      });
      await page.route("**/api/agent/order", route => json(route, { reply: "No saved preference has been changed by this message. Use Noah’s optional memory controls to review or edit preferences.", products: [], actions: [] }));
      await page.goto(new URL("/agent", base).href);
      await send(page, "Forget my preference");
      await page.getByRole("button", { name: "Manage Noah’s memory", exact: true }).click();
      const memory = page.getByRole("region", { name: "Noah’s memory", exact: true });
      await memory.getByRole("button", { name: "Preferences", exact: true }).click();
      await memory.getByRole("button", { name: "Disable & forget preferences", exact: true }).waitFor();
      await memory.getByRole("button", { name: "Delete Noah’s memory", exact: true }).waitFor();
      assert.ok(memoryRequests.length > 0 && memoryRequests.every(method => method === "GET"), "Chat and opening controls cannot mutate memory");
      assert.deepEqual(errors, []);
      results.push({ test: "Memory reply exposes existing consent/edit/delete controls without a chat-authorized write", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light");
    try {
      let calls = 0;
      await page.route("**/api/agent/order", route => { calls++; return route.abort("internetdisconnected"); });
      await page.goto(new URL("/agent", base).href);
      await page.locator("#noah-input").waitFor();
      await context.setOffline(true);
      await send(page, "Someone is following me. My card number is 4242 4242 4242 4242");
      await page.getByRole("link", { name: /Call the police/ }).waitFor();
      assert.equal(await page.getByRole("link", { name: /Call the police/ }).getAttribute("href"), "tel:10111");
      assert.equal(calls, 0, "Immediate safety help cannot depend on a request");
      assert.doesNotMatch(await page.locator('[role="log"]').innerText(), /4242/);
      assert.deepEqual(errors, []);
      results.push({ test: "Offline safety uses the raw request before redaction and makes no conversation/model request", passed: true });
    } finally { await context.close(); }
  }
  {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light");
    try {
      const requests = [];
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/api/agent/order", route => { requests.push(route.request().postDataJSON()); return json(route, { reply: "Synthetic bounded-history reply", products: [], actions: [] }); });
      await page.goto(new URL("/agent", base).href);
      for (let i = 0; i < 26; i++) {
        await send(page, `Turn ${i}: ` + "x".repeat(1900));
        await page.waitForFunction(expected => document.querySelectorAll('.message-agent').length === expected, i + 1);
      }
      const last = requests.at(-1);
      assert.equal(last.history.length, 24);
      assert.ok(last.history.every(turn => turn.role === "user" && turn.content.length <= 2000));
      assert.ok(new TextEncoder().encode(JSON.stringify(last)).byteLength < 64 * 1024);
      assert.ok(last.history[0].content.startsWith("Turn 1:"), "Keep the latest24 user turns");
      for (let i = 0; i < 16; i++) {
        await send(page, `Unicode ${i}: ` + "🌍".repeat(950));
        await page.waitForFunction(expected => document.querySelectorAll('.message-agent').length === expected, 27 + i);
      }
      const unicode = requests.at(-1);
      assert.ok(unicode.history.length < 24 && unicode.history.length > 0, "Trim older turns when UTF-8 exceeds the byte budget");
      assert.ok(new TextEncoder().encode(JSON.stringify(unicode)).byteLength < 64 * 1024);
      assert.deepEqual(errors, []);
      results.push({ test: "Long conversation sends only the latest24 bounded user turns under the64KiB request cap", passed: true });
    } finally { await context.close(); }
  }
} finally {
  await fixtures.browser.close();
  writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ synthetic: true, liveProvidersVerified: false, osKeyboardVerified: false, startedAt, finishedAt: new Date().toISOString(), sourceManifest, expectedChecks: 14, complete: results.length === 14, results }, null, 2));
}
assert.equal(results.length, 14);
console.log(`PASS ${results.length} Noah web browser groups; evidence ${fixtures.output}`);
