import assert from "node:assert/strict";
import test from "node:test";
import type { NoahAnswer } from "../lib/noah-answer";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_ALLOW_EXTERNAL_AI: "false", NOAH_PUBLIC_RESEARCH_ENABLED: "false", NOWWW_PILOT_MERCHANT_SCOPE: "pilot" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const product = (id: string, name: string, vendorId: string, businessName: string, proposalOnly = true) => ({
  id, name, vendorId, price: 25, category: "GROCERY", available: true, servedHot: false,
  priceConfirmed: !proposalOnly, vendor: { id: vendorId, businessName, services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly },
});
let rows = [
  product("milk", "Synthetic milk", "vendor_freshstop_umkomaas", "FreshStop Umkomaas"),
  product("bread", "Synthetic bread", "vendor_freshstop_umkomaas", "FreshStop Umkomaas"),
  product("other-eggs", "Synthetic eggs", "vendor_foodlovers_proposal", "Food Lover's Market"),
];
Object.assign(globalThis, { prisma: { product: { findMany: async () => rows } } });
const { POST } = await import("../app/api/agent/order/route");
const ask = async (message: string) => {
  const response = await POST(new Request("https://nowww.invalid/api/agent/order", { method: "POST", body: JSON.stringify({ message }) }));
  assert.equal(response.status, 200);
  const answer: NoahAnswer = await response.json();
  assert.equal(answer.bookingId, null);
  assert.deepEqual(answer.actions, []);
  return answer;
};

test("named branch question previews only real matching proposal rows with no branch or order claim", async () => {
  const answer = await ask("Can I order milk and bread from FreshStop in Umkomaas?");
  assert.ok(answer.constraints.merchant);
  assert.ok(answer.plan);
  assert.equal(answer.constraints.merchant.name, "FreshStop in Umkomaas");
  assert.deepEqual(answer.plan.stores.flatMap(s => s.items.map(i => i.productId)).sort(), ["bread", "milk"]);
  assert.ok(answer.plan.stores[0].proposalOnly);
  assert.ok(answer.taskState.draftActions.every(a => a.status === "blocked"));
  assert.ok(answer.plan.stores[0].items.every(i => i.indicative));
  assert.match(answer.reply, /not confirmed stock or pricing from FreshStop in Umkomaas/);
  assert.match(answer.reply, /Ordering is not available/);
});

test("missing named-merchant item cannot be substituted with another merchant", async () => {
  const answer = await ask("Could I get milk and eggs from FreshStop in Umkomaas?");
  assert.ok(answer.plan);
  assert.equal(answer.plan.stores[0].items[0].productId, "milk");
  assert.equal(answer.plan.missing[0].item, "Eggs");
  assert.match(answer.reply, /Ordering is not available/);
});

test("single product and unrelated names cannot imply a branch is eligible", async () => {
  const single = await ask("Can I order milk from FreshStop in Umkomaas?");
  assert.deepEqual(single.products.map(p => p.id), ["milk"]);
  assert.match(single.reply, /Ordering is not available/);
  assert.ok(single.taskState.draftActions.every(a => a.status === "blocked"));
  for (const name of ["New Store in Umkomaas", "FreshStop Express in Umkomaas", "FreshStop in Umkomaas or Checkers"]) {
    const unknown = await ask(`Can I order milk and bread from ${name}?`);
    assert.deepEqual(unknown.products, []);
    assert.equal(unknown.plan?.stores.length ?? 0, 0);
    assert.match(unknown.reply, /haven't substituted another merchant/);
  }
});

test("an exact named live branch wins over the brand proposal, even when items are absent", async () => {
  process.env.NOWWW_PILOT_MERCHANT_SCOPE = "all";
  rows = [...rows, product("exact-milk", "Synthetic milk", "exact", "FreshStop in Umkomaas", false)];
  try {
    const answer = await ask("Can I order milk and bread from FreshStop in Umkomaas?");
    assert.ok(answer.plan);
    assert.deepEqual(answer.plan.stores.flatMap(s => s.items.map(i => i.productId)), ["exact-milk"]);
    assert.equal(answer.plan.missing[0].item, "Bread");
    assert.doesNotMatch(answer.reply, /brand proposal/);
  } finally { rows = rows.filter(p => p.id !== "exact-milk"); process.env.NOWWW_PILOT_MERCHANT_SCOPE = "pilot"; }
});
