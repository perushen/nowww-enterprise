import assert from "node:assert/strict";
import test from "node:test";
import { keywordMatches } from "../lib/noah-search";

// Shaped like the Umkomaas pilot catalogue the rehearsal searched.
const catalogue = [
  { name: "Dhal & rice", category: "Ready meals", merchant: "Copper Chimney Umkomaas" },
  { name: "Chicken curry & rice", category: "Ready meals", merchant: "Copper Chimney Umkomaas" },
  { name: "Bucket For 1 Strips & Chicken Piece", category: "Fast food", merchant: "KFC Umkomaas" },
  { name: "Chicken Mayo Sandwich", category: "Ready meals", merchant: "Food Lover's Market" },
  { name: "Basmati Rice 1kg", category: "Groceries", merchant: "Food Lover's Market" },
  { name: "Brown Bread 700g", category: "Groceries", merchant: "FreshStop at Astron Umkomaas" },
  { name: "Full Cream Milk 2L", category: "Groceries", merchant: "FreshStop at Astron Umkomaas" },
  { name: "Price Cutter Rice Crackers", category: "Snacks", merchant: "FreshStop at Astron Umkomaas" },
];
const names = (q: string) => keywordMatches(q, catalogue).map((p) => p.name);

test("filler words find nothing: 'for' is not KFC's Bucket For 1, 'and' is not a sandwich", () => {
  const found = names("Dhal and rice from Copper Chimney for collection");
  assert.equal(found[0], "Dhal & rice");
  assert.ok(!found.some((n) => /Bucket|Sandwich/.test(n)), found.join(", "));
});

test("a named store is where the answer comes from", () => {
  assert.deepEqual(names("rice from copper chimney"), ["Dhal & rice", "Chicken curry & rice"]);
  assert.deepEqual(names("chicken at KFC"), ["Bucket For 1 Strips & Chicken Piece"]);
  // Naming a store and nothing else lists what it has.
  assert.equal(names("what does copper chimney have").length, 2);
});

test("whole words only: 'rice' is not inside 'Price', plurals still match", () => {
  const rice = names("rice");
  assert.ok(rice.includes("Basmati Rice 1kg") && rice.includes("Price Cutter Rice Crackers"));
  assert.ok(names("price").every((n) => n === "Price Cutter Rice Crackers"));
  assert.deepEqual(names("cracker"), ["Price Cutter Rice Crackers"]);
});

test("bread and milk finds bread and milk, not a bucket for one", () => {
  assert.deepEqual(names("bread and milk please").sort(), ["Brown Bread 700g", "Full Cream Milk 2L"]);
});

test("a request with no product word finds nothing rather than everything", () => {
  assert.deepEqual(names("can you get me some for now please"), []);
});

test("among equally good matches, what can be ordered comes first", () => {
  const mixed = [
    { name: "Chicken Braai Pack", category: "Groceries", merchant: "Food Lover's Market", proposalOnly: true, priceConfirmed: false },
    { name: "Quarter Chicken", category: "Ready meals", merchant: "FreshStop", priceConfirmed: false },
    { name: "Chicken curry", category: "Ready meals", merchant: "Copper Chimney", priceConfirmed: true },
  ];
  assert.deepEqual(keywordMatches("chicken", mixed).map((p) => p.name), ["Chicken curry", "Quarter Chicken", "Chicken Braai Pack"]);
});
