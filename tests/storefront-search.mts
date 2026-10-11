import assert from "node:assert/strict";
import test from "node:test";
import { filterStorefrontProducts } from "../lib/storefront-search.ts";

const products = [
  { id: "rice", name: "Basmati Rice 2kg", aisle: "Pantry", description: "Price and stock await merchant confirmation." },
  { id: "chicken", name: "Chicken Wings 1kg", aisle: "Butchery", description: "Price and stock await merchant confirmation." },
  { id: "apples", name: "Apples 1kg", aisle: "Fresh produce", description: "Demonstration selection." },
  { id: "coffee", name: "Café Blend Coffee 250g", aisle: null },
];
const ids = (query: string) => filterStorefrontProducts(products, query).map(p => p.id);

test("rice does not match generic price notices or unrelated products", () => {
  assert.deepEqual(ids("rice"), ["rice"]);
  assert.deepEqual(ids("price"), []);
  assert.deepEqual(ids("confirmation"), []);
});
test("pack size and product terms must all match regardless of order", () => {
  assert.deepEqual(ids("2kg rice"), ["rice"]);
  assert.deepEqual(ids("rice 1kg"), []);
  assert.deepEqual(ids("rice chicken"), []);
});
test("supports partial product names, accents and aisle searches", () => {
  assert.deepEqual(ids("chick"), ["chicken"]);
  assert.deepEqual(ids("CAFE"), ["coffee"]);
  assert.deepEqual(ids("fresh produce"), ["apples"]);
});
test("empty search restores the catalogue; unmatched punctuation does not", () => {
  assert.equal(filterStorefrontProducts(products, "  "), products);
  assert.deepEqual(ids("???"), []);
  assert.deepEqual(ids("rice, 2kg"), ["rice"]);
});
test("retains catalogue ordering, product identity and price metadata", () => {
  const result = filterStorefrontProducts(products, "1kg");
  assert.deepEqual(result, [products[1], products[2]]);
  assert.equal(result[0], products[1]);
});
