import assert from "node:assert/strict";
import { base, fixtureContext, json, launchFixtures } from "./browser-fixtures.mjs";

const fixtures = await launchFixtures("noah-cash-draft-browser");
const product = { id: "synthetic-combo", name: "Synthetic chicken combo", priceCents: 9999, vendorId: "synthetic-shop",
  merchant: "Synthetic shop", category: "Grocery", proposalOnly: false, priceConfirmed: true, servedHot: false };
const cases = [];
try {
  for (const cashLive of [false, true]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, "light", "USER");
    const mutations = [];
    try {
      await context.addInitScript(() => {
        const raw = localStorage.getItem("nowww-session-v2");
        if (!raw) return;
        const saved = JSON.parse(raw);
        saved.state.location = { label: "Synthetic delivery address", lat: -30.2, lng: 30.8 };
        localStorage.setItem("nowww-session-v2", JSON.stringify(saved));
      });
      await page.route("**/api/agent/order", route => json(route, { reply: "One matching item.", products: [product] }));
      await page.route("**/api/checkout", route => {
        if (route.request().method() !== "GET") { mutations.push("card"); return json(route, {}, 503); }
        return json(route, { cashLive });
      });
      await page.route("**/api/agent/confirm", route => { mutations.push("agent"); return json(route, {}, 503); });
      await page.route("**/api/checkout/cash-live/quote", route => {
        const body = route.request().postDataJSON();
        assert.equal(body.action, "quote", "The UI must not confirm or place the order without another explicit action");
        assert.deepEqual(body.items, [{ productId: product.id, quantity: 1 }]);
        assert.deepEqual(body.spendLimit, { maximumCents: 13500, inclusive: true, scope: "delivered" });
        assert.equal(body.destination.address, "Synthetic delivery address");
        mutations.push("quote only");
        return json(route, { token: "synthetic-not-a-funds-token", quote: { merchant: product.merchant,
          items: [{ productId: product.id, name: product.name, quantity: 1, unitCents: 9999 }],
          fulfillment: "delivery", deliveryCents: 3500, totalCents: 13499 } });
      });
      await page.goto(new URL("/agent", base).href);
      const input = page.getByRole("textbox", { name: "Message Noah" });
      await input.fill("Find a chicken combo.");
      await input.press("Enter");
      await page.getByRole("button", { name: "Add Synthetic chicken combo" }).click();
      const cash = page.getByRole("button", { name: "Review cash on delivery" });
      if (!cashLive) {
        await page.getByRole("heading", { name: "Your basket" }).waitFor();
        assert.equal(await cash.count(), 0);
      } else {
        await cash.waitFor();
        const budget = page.getByLabel("Maximum including delivery (R)");
        await budget.fill("90");
        await cash.click();
        await page.getByText("The listed items already exceed your delivery budget.", { exact: false }).waitFor();
        assert.deepEqual(mutations, []);
        await budget.fill("135");
        await Promise.all([page.waitForURL("**/order?fulfillment=delivery&from=noah-cash"), cash.click()]);
        await page.getByText("Noah’s basket is ready to review.", { exact: false }).waitFor();
        assert.deepEqual(mutations, [], "Moving the basket must not issue any quote, order or payment");
        await cash.click();
        await page.getByRole("button", { name: /confirm order.*134[.,]99/i }).waitFor();
        assert.deepEqual(mutations, ["quote only"], "Showing a cash total must not confirm it or start a card charge");
      }
      assert.deepEqual(errors, []);
      cases.push({ cashCapability: cashLive, passed: true, mutations, realOrders: 0 });
      console.log(`PASS Noah cash option ${cashLive ? "handoff, budget, new quote and final consent" : "hidden when server gate is off"}`);
    } finally { await context.close(); }
  }
} finally {
  await fixtures.browser.close();
  fixtures.report(cases, 2);
}
