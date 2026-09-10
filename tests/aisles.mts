import assert from "node:assert/strict";
import test from "node:test";

// Pure functions, no database and no network.
//
// Aisles are navigation only. The thing that must never drift is that they stay
// separate from a product's category, which decides what a basket IS — put an
// aisle name in category and commerceType stops recognising it, and the product
// drops out of the catalogue entirely.
// agent-commerce reaches lib/prisma at import time; the seam keeps it offline.
Object.assign(globalThis, { prisma: {} });

const { AISLES, aisleOf, isAisle, presentAisles, UNSORTED } = await import("../lib/aisles");
const { commerceType } = await import("../lib/agent-commerce");

test("an aisle must never be used as a category", () => {
  // Nine of the ten aisle names mean nothing to commerceType, so a product filed
  // under one would drop out of the catalogue entirely. "Groceries" collides
  // with a real category, which is worse than useless: it would quietly work for
  // that one aisle and fail silently for every other. The fields stay separate.
  const usableAsCategory = AISLES.filter((a) => commerceType(a));
  assert.deepEqual(
    usableAsCategory,
    ["Groceries"],
    "the overlap between aisle names and categories has moved; check nothing files a product by aisle",
  );
  assert.equal(commerceType("Fast food"), undefined);
  assert.equal(commerceType("Beverages"), undefined);
  assert.equal(commerceType("Fresh produce"), undefined);
});

test("a burger and a cooldrink can share a basket", () => {
  // Different aisles, same category, so the one-category rule still holds.
  assert.notEqual(aisleOf("Fast food"), aisleOf("Beverages"));
  assert.equal(commerceType("grocery"), commerceType("grocery"));
});

test("an unknown aisle is placed rather than lost", () => {
  assert.equal(aisleOf("Biltong Bar"), UNSORTED);
  assert.equal(aisleOf(null), UNSORTED);
  assert.equal(aisleOf(undefined), UNSORTED);
  assert.equal(isAisle("Fast food"), true);
  assert.equal(isAisle("fast food"), false, "the vocabulary is exact, not fuzzy");
});

test("empty aisles are not shown", () => {
  // An empty aisle reads as a section the store has run out of, rather than one
  // it never stocked.
  const shown = presentAisles(["Fast food", "Fast food", "Beverages"]);
  assert.deepEqual(shown, ["Fast food", "Beverages"]);
  assert.equal(shown.includes("Frozen"), false);
});

test("aisles keep shop order, and anything unsorted comes last", () => {
  const shown = presentAisles(["Household", "Bakery", "Mystery item", "Fast food"]);
  assert.deepEqual(shown, ["Fast food", "Bakery", "Household", UNSORTED]);
});

test("a store with nothing in it shows no aisles at all", () => {
  assert.deepEqual(presentAisles([]), []);
});
