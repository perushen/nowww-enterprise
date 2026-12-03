import assert from "node:assert/strict";
import test from "node:test";
import { nextCartItems, useSession } from "../lib/store";

const flour = { id: "flour", name: "Flour 1kg", price: 24, vendorId: "merchant-a", vendor: "Synthetic merchant", category: "GROCERY", qty: 2 };
const eggs = { ...flour, id: "eggs", name: "Eggs 6 pack", price: 28, qty: 1 };

test("all recipe ingredients are staged together without changing input lines", () => {
  const original = [{ ...flour, qty: 1 }];
  const result = nextCartItems(original, [flour, eggs]);
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.cart.map(item => [item.id, item.qty]), [["flour", 3], ["eggs", 1]]);
  assert.equal(original[0].qty, 1);
});

test("an invalid later ingredient leaves the persisted basket completely unchanged", () => {
  useSession.setState({ cart: [{ ...flour, qty: 1 }] });
  const original = useSession.getState().cart;
  const result = useSession.getState().addCartItems([eggs, { ...flour, id: "other", vendorId: "merchant-b" }]);
  assert.equal(result.ok, false);
  assert.equal(useSession.getState().cart, original);
  assert.deepEqual(useSession.getState().cart.map(item => item.id), ["flour"]);
  useSession.getState().clearCart();
});

test("invalid package quantities, excess total quantities and empty plans cannot partially stage", () => {
  const original = [{ ...flour, qty: 19 }];
  for (const lines of [[], [eggs, flour], [eggs, { ...flour, qty: 0.5 }], Array.from({ length: 21 }, (_, i) => ({ ...flour, id: `item-${i}`, qty: 1 }))]) {
    assert.equal(nextCartItems(original, lines).ok, false);
    assert.deepEqual(original, [{ ...flour, qty: 19 }]);
  }
});

test("account switching clears the old customer's canonical basket but retains a guest's intentional sign-in handoff", () => {
  useSession.setState({ userId: "synthetic-a", cart: [flour] });
  useSession.getState().setProfile({ userId: "synthetic-b" });
  assert.deepEqual(useSession.getState().cart, []);
  useSession.setState({ userId: "", cart: [flour] });
  useSession.getState().setProfile({ userId: "synthetic-first-sign-in" });
  assert.equal(useSession.getState().cart[0].id, flour.id);
  useSession.getState().setProfile({ userId: "" });
  assert.deepEqual(useSession.getState().cart, []);
  useSession.getState().clearSession();
});
