import assert from "node:assert/strict";
import test from "node:test";
import { routedCatalogue } from "../lib/noah-routing";
import { readMealRequest, type PlanProduct } from "../lib/meal-plans";

// Synthetic retailer/counter labels only. No test fixture certifies a brand
// relationship, current inventory, halal status, pricing or a merchant contract.
function product(id: string, name: string, merchant: string): PlanProduct {
  return { id, name, merchant, vendorId: merchant, priceCents: 1234, category: "grocery", proposalOnly: false, priceConfirmed: true, stockRemaining: 3 };
}
const foods = "Food Lover's Market Test Branch";
const stop = "FreshStop Test Branch";
const rows = [
  product("nagiah_mutton", "Nagiah's mutton curry cuts 1kg", foods),
  product("other_mutton", "Mutton curry cuts 1kg", foods),
  product("foreign_nagiah", "Nagiahs mutton curry cuts 1kg", "Other Merchant"),
  product("onions", "Onions 1kg", foods),
  product("stock", "Chicken stock cubes", foods),
  product("foreign_onions", "Onions 1kg", "Other Merchant"),
  product("whole", "Grill-to-Go full grilled chicken", stop),
  product("crispy", "Crispy Chicken fried 8-piece bucket", stop),
  product("half", "Grill to Go half grilled chicken", stop),
  product("breast_cooked", "Grill to Go grilled chicken breast", stop),
  product("raw", "Full raw chicken 2kg", stop),
  product("raw_unmarked", "Whole chicken 2kg", stop),
  product("raw_thigh", "Chicken thighs 1kg", stop),
  product("spice", "Crispy Chicken spice coating 200g", stop),
  product("foreign_whole", "Grill to Go full grilled chicken", "Other Merchant"),
  product("rice", "Cooked rice side", stop),
  product("pharmacy", "Listed pharmacy item", stop),
];

test("cooking route requires Food Lover's and explicitly labelled Nagiah's meat together", () => {
  const result = routedCatalogue("get ingredients for a mutton curry for 8", [], rows);
  assert.deepEqual(result.catalogue.map(row => row.id), ["nagiah_mutton", "onions", "stock"]);
  assert.equal(result.clarification, undefined);
  assert.match(result.notes.join(" "), /no claim is made about every branch/);
  assert.ok(!result.catalogue.some(row => row.id === "other_mutton" || row.id === "foreign_nagiah"));
});

test("a missing Nagiah's counter is disclosed without inventing or substituting meat", () => {
  const source = rows.filter(row => row.id !== "nagiah_mutton");
  const result = routedCatalogue("mutton curry for 8", [], source);
  assert.deepEqual(result.catalogue.map(row => row.id), ["onions", "stock"]);
  assert.match(result.clarification!, /haven't assumed.*stocks Nagiah's/);
  assert.ok(!result.catalogue.some(row => /mutton/i.test(row.name)));
});

test("absent Food Lover's stock stays unavailable despite the same counter name elsewhere", () => {
  const result = routedCatalogue("mutton curry for 8", [], rows.filter(row => row.merchant !== foods));
  assert.deepEqual(result.catalogue, []);
  assert.match(result.clarification!, /haven't invented Food Lover's stock/);
});

test("literal customer merchant overrides are preserved for all items or scoped meat", () => {
  const all = routedCatalogue("ingredients from Other Merchant", [], rows, "cook");
  assert.ok(all.catalogue.every(row => row.merchant === "Other Merchant"));
  const scoped = routedCatalogue("mutton from Other Merchant for 8", [], rows, "cook");
  assert.ok(scoped.catalogue.some(row => row.id === "foreign_nagiah"));
  assert.ok(scoped.catalogue.some(row => row.id === "onions"));
  assert.ok(!scoped.catalogue.some(row => row.id === "nagiah_mutton"));
  const absent = routedCatalogue("ingredients from Unlisted Store", [], rows, "cook");
  assert.deepEqual(absent.catalogue, []);
  assert.match(absent.clarification!, /haven't substituted another merchant/);
});

test("full cooked chicken requires a FreshStop full bird without raw, half or bucket substitutes", () => {
  const result = routedCatalogue("get me a full cooked chicken, rice and a pharmacy item", [], rows);
  assert.deepEqual(result.catalogue.map(row => row.id), ["whole", "rice", "pharmacy"]);
  assert.equal(result.clarification, undefined);
  const unavailable = routedCatalogue("get a full grilled chicken", [], rows.filter(row => row.id !== "whole"));
  assert.match(unavailable.clarification!, /haven't substituted raw chicken, a half chicken or a fried-pieces bucket/);
  assert.ok(!unavailable.catalogue.some(row => /chicken/i.test(row.name)));
});

test("prepared chicken prefers actual subbrand labels and rejects raw cuts or seasoning", () => {
  const result = routedCatalogue("get me fried chicken takeaway", [], rows.concat(product("generic", "Cooked chicken meal", stop)));
  assert.ok(result.catalogue.some(row => row.id === "breast_cooked"));
  assert.ok(result.catalogue.some(row => row.id === "crispy"));
  assert.ok(!result.catalogue.some(row => ["raw", "raw_unmarked", "raw_thigh", "spice", "foreign_whole"].includes(row.id)));
  assert.ok(result.catalogue.findIndex(row => row.id === "generic") > result.catalogue.findIndex(row => row.id === "crispy"));
});

test("explicit prepared food does not become a cooking request solely because it has a serving count", () => {
  const result = routedCatalogue("get precooked roast chicken for 8 people", [], rows);
  assert.ok(result.catalogue.some(row => row.id === "whole"));
  assert.ok(result.catalogue.every(row => row.merchant === stop));
});

test("unrelated current discovery can explicitly bypass earlier cooking context", () => {
  const result = routedCatalogue("show pharmacy items", ["mutton curry for 8"], rows, "discovery");
  assert.equal(result.catalogue, rows);
  assert.deepEqual(result.notes, []);
  const implicit = routedCatalogue("show pharmacy items", ["mutton curry for 8"], rows);
  assert.equal(implicit.catalogue, rows);
  const prepared = routedCatalogue("full cooked chicken", ["mutton curry from Other Merchant for 8"], rows);
  assert.ok(prepared.catalogue.some(row => row.id === "whole"));
  assert.ok(prepared.catalogue.every(row => row.merchant === stop));
});

test("a cooked counter meal is not passed off as a raw cooking ingredient", () => {
  const prepared = product("prepared_mutton", "Nagiah's cooked mutton curry", foods);
  const result = routedCatalogue("ingredients for mutton curry for 8", [], rows.concat(prepared));
  assert.ok(!result.catalogue.includes(prepared));
});

test("an explicit whole-cart merchant preference cannot bypass raw recipe meat checks", () => {
  const hot = { ...product("hot_unmarked", "Chicken portions", stop), servedHot: true };
  const unmarkedBrand = product("brand_unmarked", "Grill to Go full chicken", stop);
  const source = rows.concat(hot, unmarkedBrand);
  const result = routedCatalogue("ingredients from FreshStop Test Branch, for chicken curry for 8", [], source, "cook");
  assert.ok(result.catalogue.every(row => row.merchant === stop));
  assert.ok(result.catalogue.some(row => row.id === "raw_thigh"), "actual raw meat at the requested merchant should remain eligible");
  assert.ok(!result.catalogue.some(row => ["whole", "crispy", "half", "breast_cooked", "hot_unmarked", "brand_unmarked"].includes(row.id)));

  const onlyPrepared = source.filter(row => !["raw", "raw_unmarked", "raw_thigh"].includes(row.id));
  const unavailable = routedCatalogue("ingredients from FreshStop Test Branch, for chicken curry for 8", [], onlyPrepared, "cook");
  assert.match(unavailable.clarification!, /couldn't find raw recipe meat from FreshStop/);
  assert.ok(!unavailable.catalogue.some(row => ["whole", "crispy", "half", "breast_cooked", "hot_unmarked", "brand_unmarked"].includes(row.id)));
  assert.ok(unavailable.catalogue.every(row => onlyPrepared.includes(row)));
});

test("every routed item remains an unchanged original object with original financial data", () => {
  for (const kind of ["cook", "ready", "discovery"] as const) {
    for (let length = 0; length <= rows.length; length++) {
      const source = rows.slice(0, length);
      const result = routedCatalogue(kind === "ready" ? "full cooked chicken" : "mutton curry for 8", [], source, kind);
      assert.ok(result.catalogue.every(row => source.includes(row)));
      assert.ok(result.catalogue.every(row => row.priceCents === 1234 && row.stockRemaining === 3));
      assert.deepEqual(source, rows.slice(0, length), "the source pool was mutated");
    }
  }
});

test("the original Sunday curry prompt is one explicit dish while explicit roast plus curry remains two", () => {
  const exact = readMealRequest("Get me everything I need to make the best mutton curry for Sunday lunch")!;
  assert.deepEqual(exact.dishes.map(dish => dish.recipe.id), ["curry"]);
  const mixed = readMealRequest("make roast chicken and mutton curry for Sunday lunch for 8")!;
  assert.deepEqual(mixed.dishes.map(dish => dish.recipe.id), ["roast-chicken", "curry"]);
  const sunday = readMealRequest("make Sunday lunch for 8")!;
  assert.deepEqual(sunday.dishes.map(dish => dish.recipe.id), ["roast-chicken"]);
});
