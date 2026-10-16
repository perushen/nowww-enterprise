import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { base, launchFixtures, fixtureContext, json, checkThemeLayout } from "./browser-fixtures.mjs";

const fixtures = await launchFixtures("storefront-browser");
const results = [];
const openingProducts = JSON.parse(readFileSync(new URL("./fixtures/storefront-opening-products.json", import.meta.url), "utf8"));
try {
  for (const width of [390, 1360]) for (const theme of ["light", "dark"]) for (const merchant of [
    { id: "vendor_foodlovers_proposal", businessName: "Food Lover's Market", logoUrl: "/logos/foodlovers-tile.svg", logoOnDark: true },
    { id: "vendor_freshstop_umkomaas", businessName: "FreshStop", logoUrl: "/logos/freshstop-tile.svg", logoOnDark: true },
  ]) {
    const products = [...openingProducts[merchant.id], ...Array.from({length: 6}, (_, i) => ({id: `synthetic-${i}`, name: `Synthetic pantry item ${i + 1}`, price: 5 + i, aisle: "Pantry", category: "grocery", priceConfirmed: false}))];
    const { context, page, errors } = await fixtureContext(fixtures.browser, width, theme);
    try {
      await page.route("**/api/vendors/catalog?*", route => json(route, { merchants: [{ ...merchant, services: ["GROCERY"], proposalOnly: true, products, productCount: products.length }] }));
      await page.goto(new URL(`/merchants/${merchant.id}`, base).href);
      await page.getByRole("heading", { name: merchant.businessName, exact: true }).waitFor();
      assert.equal(await page.locator(".sf-card").count(), 24);
      assert.deepEqual(await page.locator(".sf-card h3").allTextContents(), openingProducts[merchant.id].map(p => p.name));
      assert.equal(await page.locator(".sf-card .sf-image-pending").count(), 0, "All opening products have imagery");
      assert.equal(await page.locator(".sf-card .sf-art img").count(), 24);
      await page.waitForFunction(() => { const img = document.querySelector('.sf-cover img'); return img?.complete && img.naturalWidth > 0; });
      const cover = await page.locator('.sf-cover img').getAttribute('src');
      assert.match(cover, merchant.id.includes('freshstop') ? /freshstop-cover/ : /foodlovers-cover/);
      assert.equal(await page.locator('.sf-cover img').getAttribute('alt'), '', 'Decorative covers do not duplicate the store identity');
      const header = await page.locator('.sf-profile').evaluate(el => { const cover = el.querySelector('.sf-cover').getBoundingClientRect(); const title = el.querySelector('h1').getBoundingClientRect(); return { coverHeight: cover.height, titleTop: title.top, coverBottom: cover.bottom }; });
      assert.ok(header.coverHeight >= 140 && header.coverHeight <= 280);
      assert.ok(header.titleTop >= header.coverBottom - 40, 'Store name remains in the calm lower fade area');
      await page.getByRole("button", { name: /Set your location|Change shopping area/ }).click();
      await page.getByLabel("City or area").fill("Cape Town");
      await page.getByRole("button", { name: "Save area" }).click();
      await page.getByRole("status").filter({ hasText: "Shopping for Cape Town" }).waitFor();
      await page.reload();
      await page.getByRole("status").filter({ hasText: "Shopping for Cape Town" }).waitFor();
      assert.equal(await page.getByText(/at Astron Umkomaas/).count(), 0);
      assert.equal(await page.getByRole("button", { name: /Add .* to basket/ }).count(), 0, "Proposal stores must not accept orders");
      await checkThemeLayout(page, theme);
      for (const card of await page.locator(".sf-card").all()) await card.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.querySelectorAll(".sf-card .sf-art img")].every(img => img.complete && img.naturalWidth > 0));
      await page.getByRole("heading", { name: merchant.businessName, exact: true }).scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.querySelectorAll(".sf-identity img, .sf-card:first-child img")].every(img => img.complete && img.naturalWidth > 0));
      await page.screenshot({ path: `${fixtures.output}/${merchant.id}-${width}-${theme}.png`, fullPage: true });
      await page.getByRole("button", { name: "Show more products" }).click();
      assert.equal(await page.locator(".sf-card").count(), 30);
      const search = page.getByRole("searchbox");
      await search.fill("Brown Onions");
      assert.equal(await page.locator(".sf-card").count(), 1);
      await page.getByRole("button", { name: /^Pantry/ }).click();
      await page.getByRole("heading", { name: "Nothing matches just yet." }).waitFor();
      await page.getByRole("button", { name: "Reset search and aisle" }).click();
      assert.equal(await search.inputValue(), "");
      await page.getByLabel("Sort products").selectOption("price-low");
      assert.equal(await page.locator(".sf-card h3").first().textContent(), "Synthetic pantry item 1");
      await page.getByRole("button", { name: `Switch to ${theme === "light" ? "dark" : "light"} mode` }).click();
      const other = theme === "light" ? "dark" : "light";
      await checkThemeLayout(page, other);
      await page.reload();
      await page.locator(".sf-card").first().waitFor();
      await checkThemeLayout(page, other);
      assert.deepEqual(errors, []);
      results.push({ merchant: merchant.id, width, theme, passed: true });
      console.log(`PASS ${merchant.id} ${width}px ${theme}: browsing, provenance, ordering disabled, theme persistence`);
    } finally { await context.close(); }
  }
} finally { await fixtures.browser.close(); fixtures.report(results, 8); }
assert.equal(results.length, 8);
