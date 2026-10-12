import assert from "node:assert/strict";
import test from "node:test";

/**
 * How the merchant portal names an order. Measured in Chromium on 23
 * September with a paid order waiting: the list said "GROCERY · PENDING" and
 * "PAID · cmue5vs460…", below the product editor, and the tab said nothing.
 */
const { waitingForMerchant, merchantOrderLabel, merchantTabTitle, placedAgo } = await import("../lib/merchant-orders");

const order = (over: Record<string, string>) => ({ id: "b1", status: "PENDING", ...over });

test("only a paid, unaccepted, open order is waiting for the merchant", () => {
  assert.equal(waitingForMerchant(order({ paymentStatus: "PAID", merchantStatus: "PENDING" })), true);
  assert.equal(waitingForMerchant(order({ paymentStatus: "PAID" })), true, "no merchant status yet is still pending");
  assert.equal(waitingForMerchant(order({ paymentStatus: "UNPAID", merchantStatus: "PENDING" })), false, "unpaid must not be prepared");
  assert.equal(waitingForMerchant(order({ paymentStatus: "PAID", merchantStatus: "PREPARING" })), false);
  assert.equal(waitingForMerchant(order({ paymentStatus: "PAID", merchantStatus: "PENDING", status: "CANCELLED" })), false);
});

test("every state is named in plain words, and unpaid says not to prepare", () => {
  assert.equal(merchantOrderLabel(order({ paymentStatus: "PAID", merchantStatus: "PENDING" })), "Paid — waiting for you to accept");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "UNPAID" })), "Not paid yet — do not prepare");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "PAID", merchantStatus: "PREPARING" })), "Preparing");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "PAID", merchantStatus: "READY", fulfillment: "delivery" })), "Ready — waiting for the General");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "PAID", merchantStatus: "READY", fulfillment: "collection" })), "Ready for collection");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "PAID", status: "CANCELLED" })), "Cancelled");
  assert.equal(merchantOrderLabel(order({ paymentStatus: "REFUNDED" })), "Refunded");
  for (const label of ["PENDING", "PAID", "GROCERY"]) {
    assert.notEqual(merchantOrderLabel(order({ paymentStatus: "PAID" })), label);
  }
});

test("the tab counts what is waiting", () => {
  assert.equal(merchantTabTitle(1), "(1) Order waiting · NOWWW Merchant");
  assert.equal(merchantTabTitle(3), "(3) Orders waiting · NOWWW Merchant");
  assert.equal(merchantTabTitle(0), "NOWWW Merchant");
});

test("how long ago, in words", () => {
  const now = Date.parse("2026-09-23T10:00:00Z");
  assert.equal(placedAgo("2026-09-23T09:59:40Z", now), "just now");
  assert.equal(placedAgo("2026-09-23T09:56:00Z", now), "4 min ago");
  assert.equal(placedAgo("2026-09-23T08:35:00Z", now), "1 h 25 min ago");
  assert.equal(placedAgo(undefined, now), "");
});

test("the portal puts waiting orders first and in the tab", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/merchant/page.tsx", import.meta.url), "utf8");
  const top = page.indexOf('<div className="space-y-8">');
  assert.ok(page.indexOf('aria-label="Paid orders waiting for you"', top) < page.indexOf('aria-label="Store setup checklist"', top),
    "waiting orders are no longer the first thing on the page");
  assert.match(page, /<title>\{merchantTabTitle\(waiting\.length\)\}<\/title>/);
  assert.doesNotMatch(page, /\{d\.type\} · \{d\.merchantStatus \|\| d\.status\}/, "raw status codes are back");
});

test("the app names orders the same way, refreshes by itself, and starts only paid orders", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../mobile/src/merchant-orders.ts"), read("../lib/merchant-orders.ts"),
    "mobile/src/merchant-orders.ts has drifted from lib/merchant-orders.ts -- copy it again");

  const app = read("../mobile/app/merchant.tsx");
  // It loaded on opening or a pull only, so a new paid order never appeared.
  assert.match(app, /useDashboardPoll\(load, resetAccount\)/, "the app no longer subscribes to focused updates");
  assert.match(read("../mobile/src/use-dashboard-poll.ts"), /useFocusEffect[\s\S]*poll\.start\(\)/, "opening the app no longer starts polling");
  assert.match(read("../mobile/src/dashboard-poll.ts"), /setTimeout\(\(\) => void refresh\(\), intervalMs\)/, "completed reads no longer schedule the next update");
  assert.match(app, /const sorted = \[\.\.\.waiting, \.\.\.orders\.filter/, "waiting orders are no longer first");
  assert.match(app, /\{merchantOrderLabel\(item\)\}/, "raw status codes are back");
  // "Start preparing" on an unpaid order only invited the server's refusal.
  assert.match(app, /item\.merchantStatus === "PENDING" && !waitingForMerchant\(item\) \? undefined/);
});
