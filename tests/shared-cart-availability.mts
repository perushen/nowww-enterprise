import assert from "node:assert/strict";
import test from "node:test";
import { assertSharedCatalogue } from "../lib/client-cart";
import type { CommerceProduct } from "../lib/agent-commerce";
const cart = { userId: "customer", version: 2, items: [{ productId: "meat", quantity: 2 }, { productId: "rice", quantity: 1 }], constraints: { dietary: { halal: true } }, sourceHash: null, committedCents: 0 };
const product = (id: string, proposalOnly = false): CommerceProduct => ({ id, name: id, vendorId: "v", merchant: "Fixture", category: "grocery", priceCents: 2000, proposalOnly, servedHot: false, priceConfirmed: true });
test("a missing ingredient cannot silently disappear during shared cart hydration", () => {
  assert.throws(() => assertSharedCatalogue({ cart, products: [product("rice")] }), /Nothing was removed/);
  assert.deepEqual(cart.items, [{ productId: "meat", quantity: 2 }, { productId: "rice", quantity: 1 }]);
});
test("a merchant becoming a proposal blocks hydration; all eligible items remain reviewable", () => {
  assert.throws(() => assertSharedCatalogue({ cart, products: [product("meat", true), product("rice")] }), /no longer available/);
  assert.doesNotThrow(() => assertSharedCatalogue({ cart, products: [product("rice"), product("meat")] }));
  assert.doesNotThrow(() => assertSharedCatalogue({ cart: { ...cart, items: [] }, products: [] }));
});
