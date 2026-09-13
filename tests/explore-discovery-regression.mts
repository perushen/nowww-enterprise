import assert from "node:assert/strict";
import test from "node:test";
import { categoriesNamed, closestOf, merchantsInCategory, problemFor, relevanceFor, searchProducts, type ExploreMerchant } from "../lib/explore/match";
import { shortcutsNow, subscribeExploreMoment } from "../lib/explore/moment";

const merchant = (id: string, extra: Partial<ExploreMerchant> = {}): ExploreMerchant => ({
  id, businessName: id, services: ["GROCERY"], productCount: 1,
  products: [{ id: id + "-milk", name: "Full cream milk", price: 20, aisle: "Groceries" }],
  ...extra,
});

test("proposal listings remain discoverable without outranking real merchants or claiming availability", () => {
  const demo = merchant("demo", { proposalOnly: true, featured: true, distanceKm: 0.1, deliversToYou: true });
  const live = merchant("live", { distanceKm: 4 });
  assert.deepEqual(merchantsInCategory([demo, live], "grocery").map((r) => r.merchant.id), ["live", "demo"]);
  assert.deepEqual(searchProducts([demo, live], "milk").map((r) => r.merchant.id), ["live", "demo"]);
  assert.match(relevanceFor(demo, { closestId: "demo" }), /proposal.*ordering unavailable/i);
  assert.equal(closestOf([demo, live]), null);
});

test("distance is not a fulfilment promise and invalid coordinates never win proximity", () => {
  assert.equal(relevanceFor(merchant("near", { distanceKm: 1 }), {}), "Nearby listing · delivery unconfirmed");
  assert.equal(relevanceFor(merchant("eligible", { deliversToYou: true }), {}), "Within estimated delivery range");
  const invalid = [merchant("nan", { distanceKm: NaN }), merchant("negative", { distanceKm: -1 }), merchant("infinite", { distanceKm: Infinity })];
  assert.equal(closestOf(invalid), null);
  assert.equal(closestOf([...invalid, merchant("near", { distanceKm: 1 }), merchant("far", { distanceKm: 2 })]), "near");
});

test("accented category and product names answer equivalent unaccented queries", () => {
  assert.ok(categoriesNamed("cafes").some((hit) => hit.subcategoryId === "cafes"));
  assert.ok(categoriesNamed("cafés").some((hit) => hit.subcategoryId === "cafes"));
  const cafe = merchant("cafe", { products: [{ id: "coffee", name: "Café latte", price: 30, aisle: "Beverages" }] });
  assert.equal(searchProducts([cafe], "cafe latte")[0]?.product.id, "coffee");
});

test("invalid subcategory links do not silently return the entire parent category", () => {
  assert.deepEqual(merchantsInCategory([merchant("store")], "grocery", "does-not-exist"), []);
});

test("ordinary cold products and information leaks are not interpreted as health or plumbing problems", () => {
  for (const query of ["cold drinks", "a cold drink", "have a cold beer", "cold brew coffee", "data leak", "leakproof bottle", "fluorescent light"]) assert.equal(problemFor(query), null, query);
  assert.equal(problemFor("I have a cold")?.categoryId, "pharmacy");
  assert.equal(problemFor("cold")?.categoryId, "pharmacy");
  assert.equal(problemFor("leaking tap")?.categoryId, "services");
});

test("South African time crosses from morning to lunch without changing the device timezone", () => {
  assert.equal(shortcutsNow(new Date("2026-09-15T08:59:59Z")).dayPart, "morning");
  assert.equal(shortcutsNow(new Date("2026-09-15T09:00:00Z")).dayPart, "lunch");
});

test("context subscription updates on time and visibility, and cleans up listeners", () => {
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  let tick: (() => void) | undefined;
  let cleared = false;
  let calls = 0;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    setInterval: (callback: () => void, delay: number) => { assert.equal(delay, 60_000); tick = callback; return 7; },
    clearInterval: (id: number) => { assert.equal(id, 7); cleared = true; },
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    visibilityState: "visible",
    addEventListener: documentEvents.addEventListener.bind(documentEvents),
    removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  } });
  try {
    const unsubscribe = subscribeExploreMoment(() => calls++);
    tick!(); windowEvents.dispatchEvent(new Event("focus")); documentEvents.dispatchEvent(new Event("visibilitychange"));
    assert.equal(calls, 3);
    unsubscribe();
    assert.equal(cleared, true);
    windowEvents.dispatchEvent(new Event("focus")); documentEvents.dispatchEvent(new Event("visibilitychange"));
    assert.equal(calls, 3);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow); else Reflect.deleteProperty(globalThis, "window");
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument); else Reflect.deleteProperty(globalThis, "document");
  }
});
