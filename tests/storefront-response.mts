import assert from "node:assert/strict";
import test from "node:test";
import { readStorefrontMerchant } from "../lib/storefront-response";

const id = "vendor_fixture";
const pack = { id: "milk", name: "Full Cream Milk 2L", category: "Grocery", price: 35.99, priceConfirmed: true };
const store = { id, businessName: "Fixture market", city: null, services: [], products: [pack], productCount: 1, proposalOnly: false };

test("valid requested store, valid empty shelf, and unknown store remain distinct", () => {
  assert.deepEqual(readStorefrontMerchant({ merchants: [store] }, id), store);
  const empty = { ...store, products: [], productCount: 0 };
  assert.deepEqual(readStorefrontMerchant({ merchants: [empty] }, id), empty);
  assert.equal(readStorefrontMerchant({ merchants: [{ ...store, id: "other" }] }, id), null);
});

test("duplicate store or conflicting pack identity makes the complete shelf unavailable", () => {
  assert.throws(() => readStorefrontMerchant({ merchants: [store, store] }, id), /invalid storefront/i);
  const bad = { ...store, products: [pack, { ...pack, price: 39.99 }], productCount: 2 };
  assert.throws(() => readStorefrontMerchant({ merchants: [bad] }, id), /invalid storefront/i);
});

test("invalid price, labels, product metadata or control flags do not pass through", () => {
  for (const patch of [{ price: "35.99" }, { price: Infinity }, { price: -1 }, { name: " " }, { id: "" },
    { imageUrl: { href: "/bad" } }, { description: 42 }, { priceConfirmed: "true" }]) {
    const bad = { ...store, products: [{ ...pack, ...patch }] };
    assert.throws(() => readStorefrontMerchant({ merchants: [bad] }, id), /invalid storefront/i);
  }
  assert.throws(() => readStorefrontMerchant({ merchants: [{ businessName: "No ID" }] }, id), /invalid storefront/i);
});

test("the shelf never shows more packs than the reported total, and supports a limited shelf", () => {
  const contradictory = { ...store, productCount: 0 };
  assert.throws(() => readStorefrontMerchant({ merchants: [contradictory] }, id), /invalid storefront/i);
  const capped = { ...store, productCount: 350 };
  assert.deepEqual(readStorefrontMerchant({ merchants: [capped] }, id), capped);
});

test("storefront prices are safe rand-and-cent amounts, not silently rounded", () => {
  for (const price of [35.999, 1e20]) {
    const bad = { ...store, products: [{ ...pack, price }] };
    assert.throws(() => readStorefrontMerchant({ merchants: [bad] }, id), /invalid storefront/i);
  }
  for (const price of [0, 0.1 + 0.2, 34.99]) {
    const valid = { ...store, products: [{ ...pack, price }] };
    assert.deepEqual(readStorefrontMerchant({ merchants: [valid] }, id), valid);
  }
});
