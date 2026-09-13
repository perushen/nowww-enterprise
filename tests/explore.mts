import assert from "node:assert/strict";
import test from "node:test";

// Pure functions: no database, no network.
const { CATEGORIES, categoryById, LEGACY_CATEGORY } = await import("../lib/explore/taxonomy");
const { shortcutsFor, shortcutsNow } = await import("../lib/explore/moment");
const { NEEDS, MISSIONS } = await import("../lib/explore/missions");
const { categoriesForMerchant, merchantsInCategory, searchProducts, problemFor, relevanceFor } = await import("../lib/explore/match");
const { AISLES } = await import("../lib/aisles");

type M = Parameters<typeof categoriesForMerchant>[0];

const kfc: M = {
  id: "kfc", businessName: "KFC Umkomaas", services: ["GROCERY"], productCount: 3, distanceKm: 0.4,
  products: [
    { id: "k1", name: "Zinger Burger", price: 64.9, aisle: "Fast food" },
    { id: "k2", name: "Streetwise Two with Chips", price: 52.9, aisle: "Fast food" },
    { id: "k3", name: "Soft drink 440ml", price: 25, aisle: "Beverages" },
  ],
};
const cityfuel: M = {
  id: "cf", businessName: "CityFuel Durban North", services: ["GROCERY"], productCount: 4, distanceKm: 3.1,
  products: [
    { id: "c1", name: "Full cream milk 1L", price: 26, aisle: "Groceries" },
    { id: "c2", name: "Painblok Tablets 24S", price: 45.5, aisle: "Health & beauty" },
    { id: "c3", name: "Onion Packet 1kg", price: 39.99, aisle: "Fresh produce" },
    { id: "c4", name: "Microchips cable", price: 10, aisle: "Household" },
  ],
};
const freshstop: M = {
  id: "fs", businessName: "FreshStop", services: ["GROCERY"], productCount: 2, featured: true, distanceKm: 5.2,
  products: [
    { id: "f1", name: "Full Chicken", price: 149.99, aisle: "Fast food", description: "Grill to Go · Flame Grilled Chicken" },
    { id: "f2", name: "Seattle cappuccino (regular)", price: 38, aisle: "Beverages" },
  ],
};

test("every category is complete and uniquely addressable", () => {
  const ids = CATEGORIES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "category ids are unique");
  assert.ok(CATEGORIES.length >= 15, "the architecture covers the brief's primary categories");
  for (const c of CATEGORIES) {
    assert.ok(c.label && c.blurb && c.icon && c.searchPlaceholder, c.id + " needs a label, blurb, icon and search prompt");
    assert.ok(c.subcategories.length > 0, c.id + " has subcategories");
    const subIds = c.subcategories.map((s) => s.id);
    assert.equal(new Set(subIds).size, subIds.length, c.id + " subcategory ids are unique");
    for (const aisle of [...c.aisles, ...c.subcategories.flatMap((s) => s.aisles ?? [])]) {
      assert.ok((AISLES as readonly string[]).includes(aisle), aisle + " in " + c.id + " is a real aisle");
    }
  }
});

test("regulated and urgent categories say what they are", () => {
  assert.equal(categoryById("safety")?.kind, "urgent");
  assert.match(categoryById("safety")!.notice!, /commercial services, not emergency response/i);
  assert.match(categoryById("pharmacy")!.notice!, /prescription/i);
  assert.ok(categoryById("mobility")?.journeys?.some((j) => j.href === "/ride"), "rides are real without a merchant");
  for (const legacy of Object.values(LEGACY_CATEGORY)) assert.ok(categoryById(legacy), legacy + " is a real destination");
});

test("the first screen offers five shortcuts that fit the hour", () => {
  for (const part of ["morning", "lunch", "afternoon", "evening", "late"] as const) {
    const shortcuts = shortcutsFor(part, "Tue");
    assert.equal(shortcuts.length, 5);
    for (const s of shortcuts) {
      const c = categoryById(s.categoryId);
      assert.ok(c, s.label + " points at a real category");
      if (s.subcategoryId) assert.ok(c!.subcategories.some((x) => x.id === s.subcategoryId), s.label + " points at a real subcategory");
    }
  }
  assert.ok(shortcutsFor("morning", "Tue").some((s) => s.label === "Coffee"));
  assert.ok(shortcutsFor("late", "Tue").some((s) => s.categoryId === "safety"), "late at night, safety is one press away");
  assert.ok(shortcutsFor("evening", "Fri").some((s) => s.categoryId === "things-to-do"), "Friday evening leans towards going out");
  // 05:30 UTC is 07:30 in Johannesburg.
  assert.equal(shortcutsNow(new Date("2026-09-15T05:30:00Z")).dayPart, "morning");
});

test("needs and missions lead somewhere real", () => {
  for (const need of NEEDS) assert.ok(categoryById(need.categoryId), need.label);
  for (const mission of MISSIONS) {
    assert.ok(mission.prompt.length > 10);
    for (const step of mission.steps) {
      const c = categoryById(step.categoryId);
      assert.ok(c, mission.id + " step " + step.label);
      if (step.subcategoryId) assert.ok(c!.subcategories.some((s) => s.id === step.subcategoryId), mission.id + " " + step.subcategoryId);
    }
  }
});

test("a merchant belongs where its own products put it", () => {
  assert.ok(categoriesForMerchant(kfc).includes("food-drink"));
  assert.ok(categoriesForMerchant(kfc).includes("grocery"), "its drinks are grocery");
  assert.ok(!categoriesForMerchant(kfc).includes("automotive"));
  const cf = categoriesForMerchant(cityfuel);
  assert.ok(cf.includes("pharmacy") && cf.includes("fresh-produce") && cf.includes("grocery"));
});

test("prepared food stays a meal, and a stray word places nothing", () => {
  const shop: M = {
    id: "s", businessName: "Corner", services: ["GROCERY"], productCount: 3,
    products: [
      { id: "p1", name: "Popcorn Chicken Large", price: 40, aisle: "Fast food" },
      { id: "p2", name: "Sunflower oil 750ml", price: 45, aisle: "Pantry" },
      { id: "p3", name: "Bluff Meat Supply Boerewors 500g", price: 80, aisle: "Frozen" },
    ],
  };
  const placed = categoriesForMerchant(shop);
  assert.ok(placed.includes("food-drink"));
  assert.ok(!placed.includes("automotive"), "cooking oil is not engine oil");
  assert.deepEqual(merchantsInCategory([shop], "grocery", "snacks"), [], "popcorn chicken is not a snack");
  assert.deepEqual(merchantsInCategory([shop], "food-drink", "fast-food")[0].matches.map((p) => p.id), ["p1"], "frozen boerewors is not fast food");
  assert.equal(merchantsInCategory([shop], "fresh-produce", "butchers")[0]?.matches[0]?.id, "p3");
});

test("a category lists merchants with featured, then nearest, first", () => {
  const food = merchantsInCategory([kfc, cityfuel, freshstop], "food-drink");
  assert.deepEqual(food.map((r) => r.merchant.id), ["fs", "kfc"], "CityFuel lists no food and is left out");
  const fast = merchantsInCategory([kfc, freshstop], "food-drink", "fast-food");
  assert.ok(fast.find((r) => r.merchant.id === "kfc")!.matches.some((p) => p.id === "k1"));
  assert.deepEqual(merchantsInCategory([kfc], "automotive"), [], "an empty category is empty, not padded");
});

test("one search finds a product wherever it is stocked", () => {
  const milk = searchProducts([kfc, cityfuel, freshstop], "milk");
  assert.deepEqual(milk.map((h) => h.product.id), ["c1"]);
  assert.deepEqual(searchProducts([kfc, cityfuel], "chips").map((h) => h.product.id), ["k2"], "every word must match, as a word");
  assert.deepEqual(searchProducts([kfc, cityfuel], "avocados"), [], "nothing is invented for an unstocked product");
  assert.ok(searchProducts([freshstop], "chicken").length === 1, "plural and description matching");
});

test("a described problem is mapped to the help that answers it", () => {
  const car = problemFor("My car won't start");
  assert.equal(car?.categoryId, "automotive");
  assert.deepEqual(car?.subcategoryIds, ["battery", "roadside", "tow", "mechanics"]);
  assert.equal(problemFor("the battery is dead")?.categoryId, "automotive");
  assert.equal(problemFor("burst pipe in the kitchen")?.categoryId, "services");
  assert.equal(problemFor("dinner for two"), null);
});

test("the reason shown for a merchant is always true", () => {
  assert.equal(relevanceFor(freshstop, {}), "Featured on NOWWW");
  assert.equal(relevanceFor(kfc, { closestId: "kfc" }), "Closest to you");
  assert.equal(relevanceFor(cityfuel, { matches: 2, inWhat: "Grocery" }), "2 items in Grocery");
  for (const reason of [relevanceFor(kfc, {}), relevanceFor(cityfuel, {})]) {
    assert.doesNotMatch(reason, /★|rated|popular|trending|min\b|fast/i, "no invented ratings, popularity or speed");
  }
});
