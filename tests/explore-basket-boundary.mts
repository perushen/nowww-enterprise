import assert from "node:assert/strict";
import test from "node:test";
import { nextCartAddition, useSession, type CartItem } from "../lib/store";

const milk = { id: "milk", name: "Milk", price: 20, vendor: "Same trading name", vendorId: "merchant-a", category: "GROCERY" };
const existing: CartItem[] = [{ ...milk, qty: 2 }];

test("new and same-merchant additions keep identity and quantities", () => {
  const first = nextCartAddition([], milk);
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.cart[0].vendorId, "merchant-a");
  const more = nextCartAddition(existing, { ...milk, qty: 3 });
  assert.equal(more.ok, true);
  if (more.ok) assert.equal(more.cart[0].qty, 5);
  assert.equal(existing[0].qty, 2, "input basket is immutable");
});

test("different merchant IDs are rejected even if their trading names match", () => {
  const result = nextCartAddition(existing, { ...milk, id: "other-milk", vendorId: "merchant-b" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /Complete or clear/i);
  assert.equal(existing.length, 1);
  assert.equal(existing[0].qty, 2);
});

test("legacy baskets are preserved and ask for review before new additions", () => {
  const legacy = [{ id: "old", name: "Saved item", price: 15, qty: 1, vendor: "Old shop" }];
  const result = nextCartAddition(legacy, milk);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /saved basket needs review/i);
  assert.equal(legacy[0].id, "old");
  assert.equal(nextCartAddition([], { ...milk, vendorId: undefined }).ok, false);
});

test("checkout category boundary accepts food synonyms and rejects incompatible categories", () => {
  assert.equal(nextCartAddition(existing, { ...milk, id: "meal", category: "food" }).ok, true);
  assert.equal(nextCartAddition(existing, { ...milk, id: "serum", category: "BEAUTY" }).ok, false);
  assert.equal(nextCartAddition([], { ...milk, category: "PHARMACY" }).ok, false);
});

test("client quantity and line limits match the server basket limits", () => {
  for (const qty of [0, -1, 0.5, 19, NaN]) assert.equal(nextCartAddition(existing, { ...milk, qty }).ok, false);
  assert.equal(nextCartAddition(existing, { ...milk, qty: 18 }).ok, true);
  const full = Array.from({ length: 20 }, (_, i) => ({ ...milk, id: String(i), qty: 1 }));
  assert.equal(nextCartAddition(full, { ...milk, id: "extra" }).ok, false);
  assert.equal(nextCartAddition(full, { ...milk, id: "0" }).ok, true);
});

test("a failed meal-plan addition or replacement preserves the entire original basket", () => {
  const previous = useSession.getState();
  try {
    useSession.setState({ cart: existing });
    const add = useSession.getState().addSelectionToCart;
    const batch = [milk, { ...milk, id: "bread", qty: 21 }];
    assert.equal(add(batch, false).ok, false);
    assert.equal(add(batch, true).ok, false);
    assert.equal(add([], true).ok, false);
    assert.deepEqual(useSession.getState().cart, existing);
    assert.equal(add([{ ...milk, id: "bread" }], true).ok, true);
    assert.deepEqual(useSession.getState().cart.map(item => item.id), ["bread"]);
  } finally {
    useSession.setState(previous);
  }
});
