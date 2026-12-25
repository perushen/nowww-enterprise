import assert from "node:assert/strict";
import test from "node:test";
import { readStorefrontMerchant, storefrontCanAdd, readStorefrontReceipt } from "../lib/storefront-response";

const id = "vendor_fixture";
const pack = { id: "milk", name: "Full Cream Milk 2L", category: "Grocery", price: 35.99, priceConfirmed: true };
const store = { id, businessName: "Fixture market", city: null, services: [], products: [pack], productCount: 1, proposalOnly: false };

test("valid requested store, valid empty shelf, and unknown store remain distinct", () => {
  assert.deepEqual(readStorefrontMerchant({ count: 1, merchants: [store] }, id), store);
  const empty = { ...store, products: [], productCount: 0 };
  assert.deepEqual(readStorefrontMerchant({ count: 1, merchants: [empty] }, id), empty);
  assert.equal(readStorefrontMerchant({ count: 0, merchants: [] }, id), null);
});

test("duplicate store or conflicting pack identity makes the complete shelf unavailable", () => {
  assert.throws(() => readStorefrontMerchant({ count: 2, merchants: [store, store] }, id), /invalid storefront/i);
  const bad = { ...store, products: [pack, { ...pack, price: 39.99 }], productCount: 2 };
  assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [bad] }, id), /invalid storefront/i);
});

test("invalid price, labels, product metadata or control flags do not pass through", () => {
  for (const patch of [{ price: "35.99" }, { price: Infinity }, { price: -1 }, { name: " " }, { id: "" },
    { imageUrl: { href: "/bad" } }, { description: 42 }, { priceConfirmed: "true" }]) {
    const bad = { ...store, products: [{ ...pack, ...patch }] };
    assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [bad] }, id), /invalid storefront/i);
  }
  assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [{ businessName: "No ID" }] }, id), /invalid storefront/i);
});

test("the shelf never shows more packs than the reported total, and supports a limited shelf", () => {
  const contradictory = { ...store, productCount: 0 };
  assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [contradictory] }, id), /invalid storefront/i);
  const capped = { ...store, productCount: 350 };
  assert.deepEqual(readStorefrontMerchant({ count: 1, merchants: [capped] }, id), capped);
});

test("storefront prices are safe rand-and-cent amounts, not silently rounded", () => {
  for (const price of [35.999, 1e20]) {
    const bad = { ...store, products: [{ ...pack, price }] };
    assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [bad] }, id), /invalid storefront/i);
  }
  for (const price of [0, 0.1 + 0.2, 34.99]) {
    const valid = { ...store, products: [{ ...pack, price }] };
    assert.deepEqual(readStorefrontMerchant({ count: 1, merchants: [valid] }, id), valid);
  }
});

test("missing eligibility flags cannot make a shelf appear active", () => {
  assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [{ ...store, proposalOnly: undefined }] }, id), /invalid storefront/i);
  assert.throws(() => readStorefrontMerchant({ count: 1, merchants: [{ ...store,
    products: [{ ...pack, priceConfirmed: undefined }] }] }, id), /invalid storefront/i);
});

test("single-store responses require a complete count, no competing or foreign store", () => {
  for (const payload of [
    { merchants: [store] },
    { count: 2, merchants: [store] },
    { count: 1, merchants: [] },
    { count: 1, merchants: [{ ...store, id: "wrong" }] },
    { count: 2, merchants: [store, { ...store, id: "wrong" }] },
    { count: 1, merchants: [{ ...store, products: [], productCount: 1 }] },
  ]) {
    assert.throws(() => readStorefrontMerchant(payload, id), /invalid storefront/i);
  }
});

test("only the current exact confirmed pack from a nonproposal store can be added", () => {
  assert.equal(storefrontCanAdd(store, pack), true);
  assert.equal(storefrontCanAdd(null, pack), false);
  assert.equal(storefrontCanAdd({ ...store, proposalOnly: true }, pack), false);
  for (const changed of [{ ...pack, priceConfirmed: false }, { ...pack, id: "other" },
    { ...pack, price: 36.99 }, { ...pack, name: "Different pack" }]) {
    assert.equal(storefrontCanAdd(store, changed), false);
  }
  const unconfirmed = { ...pack, priceConfirmed: false };
  assert.equal(storefrontCanAdd({ ...store, products: [unconfirmed] }, pack), false);
  const free = { ...pack, price: 0 };
  assert.equal(storefrontCanAdd({ ...store, products: [free] }, free), false);
});

test("receipt validation rejects partial, redirected, wrong-target and non-JSON responses", async () => {
  // Synthetic fetch metadata, no network call. The component supplies an absolute expected URL.
  const url = "http://localhost:3000/api/vendors/catalog?merchant=vendor_fixture";
  const receipt = (status: number, mediaType: string, actual = url, redirected = false) => {
    const response = new Response(JSON.stringify({ count: 1, merchants: [store] }), {
      status, headers: { "content-type": mediaType },
    });
    Object.defineProperties(response, { url: { value: actual }, redirected: { value: redirected } });
    return response;
  };
  assert.deepEqual(await readStorefrontReceipt(receipt(200, "application/json; charset=utf-8"), url, id), store);
  for (const response of [
    receipt(202, "application/json"), receipt(206, "application/json"), receipt(207, "application/json"),
    receipt(200, "text/html"), receipt(200, "application/json", url, true),
    receipt(200, "application/json", url + "&other=true"),
  ]) await assert.rejects(readStorefrontReceipt(response, url, id), /catalogue unavailable/i);
});
