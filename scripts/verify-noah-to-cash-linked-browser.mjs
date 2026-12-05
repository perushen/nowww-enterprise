import assert from "node:assert/strict";
import { base, fixtureContext, json, launchFixtures } from "./browser-fixtures.mjs";

const db = "postgresql://postgres@127.0.0.1:59439/nowww_live_cash_disposable";
const origin = "http://127.0.0.1:36867";
const totalCents = 13499;
const maximumCents = 13500;

/**
 * Route the real browser action into the in-process, disposable cash handler.
 * No outbound fetch or extra app route. The caller continues the same minted
 * booking through staff handlers and receipt; this browser stops at tracking.
 * @returns {Promise<{request: Record<string, unknown>, body: {bookingId: string, reused: boolean}}>}
 */
export async function verifyNoahToCashBrowser({ product, dropoff, callCash, assertNoCashOrder }) {
  assert.equal(process.env.DATABASE_URL, db);
  assert.equal(process.env.NOWWW_LINKED_NOAH_CASH_BROWSER, "1");
  assert.equal(base.origin, origin);
  assert.equal(process.env.VERCEL_ENV, undefined);
  assert.equal(process.env.NOWWW_LIVE_COD_ENABLED, undefined);
  assert.match(product.id, /^synthetic-/);
  assert.match(product.merchant, /^Synthetic /);
  assert.match(dropoff.address, /^Synthetic /);
  assert.equal(product.priceCents, 9999);
  const { browser, report } = await launchFixtures("linked-noah-cash-browser");
  const cases = [];
  const { context, page, errors } = await fixtureContext(browser, 390, "light", "USER");
  let quoteData;
  /** @type {{ value?: {request: Record<string, unknown>, body: {bookingId: string, reused: boolean}} }} */
  const captured = {};
  let rejectedWrite = false;
  let callbackError;
  let quotes = 0;
  try {
    await context.addInitScript((place) => {
      const raw = localStorage.getItem("nowww-session-v2");
      if (!raw) return;
      const current = JSON.parse(raw);
      current.state.location = { label: place.address, lat: place.lat, lng: place.lng };
      localStorage.setItem("nowww-session-v2", JSON.stringify(current));
    }, dropoff);
    await page.route("**/api/agent/order", route => json(route, { reply: "One matching test item.", products: [product] }));
    await page.route("**/api/agent/confirm", route => { rejectedWrite = true; return json(route, {}, 503); });
    await page.route("**/api/checkout", route => {
      if (route.request().method() !== "GET") { rejectedWrite = true; return json(route, {}, 503); }
      return json(route, { cashLive: true });
    });
    await page.route("**/api/checkout/cash-live/quote", async route => {
      try {
        assert.equal(route.request().method(), "POST");
        const request = route.request().postDataJSON();
        if (request.action === "quote") {
          assert.deepEqual(request.items, [{ productId: product.id, quantity: 1 }]);
          assert.deepEqual(request.spendLimit, { maximumCents, inclusive: true, scope: "delivered" });
          assert.deepEqual(request.destination, dropoff);
          await assertNoCashOrder();
        } else {
          assert.equal(request.action, "confirm");
          assert.equal(request.token, quoteData.token);
          assert.equal(request.totalCents, totalCents);
          assert.equal(request.confirmed, true);
          assert.equal(captured.value, undefined);
        }
        const response = await callCash(request);
        assert.equal(response.status, 200, "Exact cash HTTP handler rejected the browser request");
        const body = await response.json();
        if (request.action === "quote") {
          quotes++;
          quoteData = body;
          assert.equal(quoteData.quote.totalCents, totalCents);
          assert.equal(quoteData.quote.deliveryCents, 3500);
          await assertNoCashOrder();
        } else {
          captured.value = { request, body };
          assert.match(body.bookingId, /^cod_[a-f0-9-]{36}$/);
        }
        await json(route, body);
      } catch (error) {
        callbackError = error;
        await json(route, { error: "Isolated fixture could not verify this request." }, 500);
      }
    });
    await page.goto(new URL("/agent", base).href);
    const input = page.getByRole("textbox", { name: "Message Noah" });
    await input.fill("Find a chicken combo.");
    await input.press("Enter");
    await page.getByRole("button", { name: "Add " + product.name }).click();
    await page.getByLabel("Maximum including delivery (R)").fill("135");
    const cash = page.getByRole("button", { name: "Review cash on delivery" });
    await Promise.all([page.waitForURL("**/order?fulfillment=delivery&from=noah-cash"), cash.click()]);
    await page.getByText("Noah’s basket is ready to review.", { exact: false }).waitFor();
    assert.equal(quotes, 0);
    assert.equal(rejectedWrite, false);
    await assertNoCashOrder();
    await cash.click();
    const confirm = page.getByRole("button", { name: /confirm order.*134[.,]99/i });
    await confirm.waitFor();
    assert.equal(captured.value, undefined);
    await assertNoCashOrder();
    await Promise.all([page.waitForURL("**/track/cod_*"), confirm.click()]);
    assert.ok(captured.value, "Expected a booking from the cash handler");
    assert.equal(page.url(), base.origin + "/track/" + captured.value.body.bookingId);
    assert.equal(quotes, 1);
    assert.equal(rejectedWrite, false);
    assert.deepEqual(errors, []);
    cases.push({ passed: true, cashQuoteFromActualHandler: true, explicitBrowserConsent: true, electronicCheckoutWrites: 0 });
    return captured.value;
  } catch (error) {
    throw callbackError || error;
  } finally {
    await context.close();
    await browser.close();
    report(cases, 1);
  }
}
