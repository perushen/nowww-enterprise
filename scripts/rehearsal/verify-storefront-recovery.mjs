/** Actual storefront page; catalogue responses are intercepted, all writes blocked. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const playwright = await import(process.env.SMOKE_PLAYWRIGHT || "playwright-core");
const chromium = playwright.chromium ?? playwright.default.chromium;
const origin = process.env.FRESHSTOP_FIXTURE_ORIGIN || "http://127.0.0.1:38294";
assert.equal(new URL(origin).hostname, "127.0.0.1");
const merchant = {
  id: "vendor_freshstop_umkomaas", businessName: "FreshStop Umkomaas", city: "Umkomaas",
  services: [], products: [], productCount: 0, proposalOnly: true,
};
const milk = {id: "milk-fixture", name: "Full Cream Milk 2L", price: 35.99, category: "Grocery", priceConfirmed: true};
const output = new URL("../../coverage/storefront-recovery/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROMIUM, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  for (const [width, colorScheme] of [[320, "light"], [430, "dark"]]) {
    const context = await browser.newContext({ viewport: { width, height: 780 }, colorScheme, reducedMotion: "reduce" });
    try {
      let reply = "missing";
      let catalogReads = 0;
      let writes = 0;
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!["GET", "HEAD"].includes(request.method())) { writes++; return route.abort(); }
        if (url.pathname !== "/api/vendors/catalog") return route.continue();
        assert.equal(url.searchParams.get("merchant"), merchant.id);
        catalogReads++;
        if (reply === "stall") return; // Deliberately leave the network request pending.
        if (reply === "error") return route.fulfill({status: 503, json: { error: "fixture" }});
        if (reply === "malformed") return route.fulfill({json: { merchants: null }});
        if (reply === "duplicate-pack") return route.fulfill({json: {merchants: [{
          ...merchant, proposalOnly: false, productCount: 2,
          products: [milk, {...milk, price: 39.99}],
        }]}});
        if (reply === "fractional-price" || reply === "contradictory-count") return route.fulfill({json: {merchants: [{
          ...merchant, proposalOnly: false, productCount: reply === "contradictory-count" ? 0 : 1,
          products: [{...milk, price: reply === "fractional-price" ? 35.999 : milk.price}],
        }]}});
        if (reply === "proposal-pack") return route.fulfill({json: {merchants: [{...merchant, products: [milk], productCount: 1}]}});
        return route.fulfill({json: { merchants: reply === "missing" ? [] : [merchant] }});
      });
      const page = await context.newPage();
      const path = `${origin}/merchants/${merchant.id}`;
      await page.goto(path, { timeout: 120000 });
      await page.getByRole("heading", {name: "Store not listed", exact: true}).waitFor({timeout: 5000});
      assert.equal(await page.getByRole("button", {name: "Try again"}).count(), 0);
      assert.equal(await page.getByRole("link", {name: "Browse Marketplace"}).getAttribute("href"), "/explore");
      const unavailable = page.getByRole("heading", {name: "Couldn’t load the store", exact: true});
      for (const mode of ["duplicate-pack", "fractional-price", "contradictory-count", "malformed", "error", "stall"]) {
        reply = mode;
        const previousReads = catalogReads;
        await page.reload();
        await unavailable.waitFor({timeout: 11000});
        // Next development strict mode can restart the initial effect once.
        assert([1, 2].includes(catalogReads - previousReads), "Only the initial read, plus a possible strict-mode restart");
        const settledReads = catalogReads;
        await page.waitForTimeout(250);
        assert.equal(catalogReads, settledReads, "No automatic retry after failure");
        assert.equal(await page.getByRole("heading", {name: "Store not listed"}).count(), 0);
        assert.equal(await page.getByRole("button", {name: /Add .* to basket/}).count(), 0);
      }
      await page.addStyleTag({content: "nextjs-portal { display: none !important; }"});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({path: new URL(`store-retry-${colorScheme}.png`, output).pathname});
      reply = "ready";
      const retry = page.getByRole("button", {name: "Try again"});
      await retry.focus();
      const beforeRetry = catalogReads;
      await retry.press("Enter");
      const heading = page.getByRole("heading", {name: "FreshStop", exact: true});
      await heading.waitFor();
      await page.waitForFunction(() => document.activeElement?.tagName === "H1");
      assert.equal(catalogReads, beforeRetry + 1);
      await page.getByRole("heading", {name: "No products listed yet."}).waitFor();
      assert.equal(await unavailable.count(), 0);
      reply = "proposal-pack";
      await page.reload();
      await page.getByRole("heading", {name: milk.name, exact: true}).waitFor();
      assert.equal(await page.getByRole("button", {name: /Add .* to basket/}).count(), 0);
      assert.equal(writes, 0);
      console.log(`PASS ${width}px ${colorScheme}: unlisted, duplicate pack, invalid price/count, malformed, 503, stalled request, keyboard retry, empty shelf and browse-only proposal; zero writes`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
