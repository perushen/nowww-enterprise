import test from "node:test";
import assert from "node:assert/strict";
import { NOAH_CASH_REVIEW_PATH, noahCashBudget, noahCashCapability, noahCashDraft } from "../lib/noah-cash-draft";

const line = { id: "chicken-combo", name: "Chicken combo", priceCents: 9999, vendorId: "merchant", merchant: "FreshStop",
  category: "Grocery", proposalOnly: false, servedHot: true, priceConfirmed: true, quantity: 1 };
test("Noah's cash handoff is only a display draft; it carries no consent, address, token or checkout amount", () => {
  assert.deepEqual(noahCashDraft([line]), [{ id: line.id, name: line.name, price: 99.99,
    qty: 1, vendor: line.merchant, vendorId: line.vendorId, category: line.category }]);
  assert.equal(NOAH_CASH_REVIEW_PATH, "/order?fulfillment=delivery&from=noah-cash");
});
test("cash handoff rejects unpriced, indicative, proposal, malformed and non-goods items or mixed merchants", () => {
  for (const row of [{ priceCents: 0 }, { priceConfirmed: false }, { proposalOnly: true }, { quantity: 21 },
    { category: "ride" }, { id: "../checkout" }, { priceCents: Number.NaN }]) assert.equal(noahCashDraft([{ ...line, ...row }]), null);
  assert.equal(noahCashDraft([line, line]), null);
  assert.equal(noahCashDraft([line, { ...line, id: "other-line", vendorId: "other-merchant" }]), null);
  assert.equal(noahCashDraft([]), null);
});
test("cash is shown only when the signed-off checkout capability is explicitly reported", () => {
  for (const value of [undefined, null, { cashLive: "true" }, { cashLive: false }, { cashRehearsal: true }]) assert.equal(noahCashCapability(value), false);
  assert.equal(noahCashCapability({ cashLive: true }), true);
});
test("a fresh cash budget is an explicit delivered cap with exact cent precision", () => {
  assert.deepEqual(noahCashBudget("134,99"), { maximumCents: 13499, inclusive: true, scope: "delivered" });
  for (const text of ["", "0", "NaN", "R135", "1e2", "100000.01", "20.005"]) assert.equal(noahCashBudget(text), null);
});
test("changing a signed-in account cannot leave a scoped cash basket without its budget", async () => {
  const { useSession } = await import("../lib/store");
  const state = useSession.getState();
  const cart = noahCashDraft([line])!;
  const cartSpendLimit = noahCashBudget("135")!;
  try {
    useSession.setState({ userId: "synthetic-first", cart, cartSpendLimit });
    useSession.getState().setProfile({ userId: "synthetic-first", name: "Same account" });
    assert.deepEqual(useSession.getState().cart, cart);
    assert.deepEqual(useSession.getState().cartSpendLimit, cartSpendLimit);
    useSession.getState().setProfile({ userId: "synthetic-second" });
    assert.deepEqual(useSession.getState().cart, []);
    assert.equal(useSession.getState().cartSpendLimit, null);
  } finally { useSession.setState(state, true); }
});
