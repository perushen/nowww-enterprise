import assert from "node:assert/strict";
import test from "node:test";
import { publicEvidence, productConstraintIssue, validateConstraints } from "../lib/product-evidence";
import { mergeNoahConstraints, noahConstraintsFromTurns } from "../lib/noah-constraints";
import { buildMealPlan, readMealRequest } from "../lib/meal-plans";
import { reviewedHalalEvidence, halalEvidence } from "./helpers/catalogue-evidence";

test("ordinary commerce does not require halal evidence; explicit restrictions still do", () => {
  const product = { id: "m", name: "Mutton curry cuts 1kg", priceCents: 10000, vendorId: "v", merchant: "Fixture merchant", category: "grocery", proposalOnly: false, priceConfirmed: true, stockRemaining: 20 };
  assert.equal(productConstraintIssue(product, {}), null);
  assert.equal(productConstraintIssue(product, { dietary: {} }), null);
  assert.ok(productConstraintIssue(product, { dietary: { halal: true } }));
  assert.ok(productConstraintIssue(product, { dietary: { avoid: ["peanut"] } }));
  const plain = buildMealPlan(readMealRequest("everything for a mutton curry for eight")!, [product]);
  assert.equal(plain.stores.length, 1);
  const restricted = buildMealPlan(readMealRequest("everything for a halal mutton curry for eight")!, [product]);
  assert.equal(restricted.stores.length, 0);
  assert.ok(restricted.missing.length > 0);
});

test("a halal product or merchant name does not establish certification", () => {
  for (const name of ["Halal mutton", "Halaal rice", "Droëwors", "Salami", "Worcestershire sauce"]) {
    assert.ok(productConstraintIssue({ name }, { dietary: { halal: true } }));
  }
  assert.equal(publicEvidence({ ...reviewedHalalEvidence, reviewedBy: "" }), undefined);
  assert.equal(publicEvidence({ ...reviewedHalalEvidence, verifiedAt: new Date(Date.now() + 5000).toISOString() }), undefined);
});

test("expired, revoked or unsupported evidence is unusable; public summaries omit the reviewer", () => {
  assert.equal(publicEvidence(null), undefined);
  assert.equal(publicEvidence({ ...reviewedHalalEvidence, claims: ["kosher"] }), undefined);
  assert.equal(publicEvidence({ ...reviewedHalalEvidence, expiresAt: new Date(0).toISOString() }), undefined);
  const e = publicEvidence(reviewedHalalEvidence)!;
  assert.equal(e.verified, true);
  assert.ok(!JSON.stringify(e).includes("fixture-operator"));
  assert.ok(productConstraintIssue({ name: "Mutton", dietaryEvidence: e }, { dietary: { halal: true } }, Date.parse(e.expiresAt)));
});

test("vegan implies vegetarian, but halal and ingredient names never imply allergen exclusions", () => {
  const dietaryEvidence = { ...halalEvidence, claims: ["vegan"], freeFrom: ["milk"] };
  assert.equal(productConstraintIssue({ name: "Plant milk", dietaryEvidence }, { dietary: { vegetarian: true, avoid: ["milk"] } }), null);
  assert.ok(productConstraintIssue({ name: "Plant milk", dietaryEvidence }, { dietary: { vegan: true, avoid: ["peanut"] } }));
  assert.ok(productConstraintIssue({ name: "Rice", dietaryEvidence: halalEvidence }, { dietary: { unresolved: true } }));
});

test("later budgets and dietary requirements preserve earlier hard constraints", () => {
  const before = { invalidBudget: true, dietary: { halal: true, avoid: ["peanut"] } };
  const next = mergeNoahConstraints(before, { budget: { maximumCents: 50000, inclusive: true, currency: "ZAR" }, dietary: { avoid: ["milk"] } });
  assert.equal(next.invalidBudget, undefined);
  assert.equal(next.dietary!.halal, true);
  assert.deepEqual(next.dietary!.avoid, ["peanut", "milk"]);
  assert.deepEqual(before.dietary.avoid, ["peanut"]);
  const context = noahConstraintsFromTurns(["halal, no peanuts, under R500", "also without dairy", "make it for eight"]);
  assert.equal(context.budget!.maximumCents, 50000);
  assert.equal(context.budget!.inclusive, false);
  assert.deepEqual(context.dietary!.avoid, ["peanut", "milk"]);
});

test("constraint schemas reject invented authorisation, foreign currencies and unsafe monetary values", () => {
  for (const value of [{ approved: true }, { budget: { maximumCents: 1, inclusive: true, currency: "USD" } }, { dietary: { avoid: ["unknown"] } }, { dietary: { halal: "yes" } }, { budget: { maximumCents: 1.5, inclusive: true, currency: "ZAR" } }]) {
    assert.throws(() => validateConstraints(value));
  }
});

test("known insufficient stock and more than twenty packs are gaps, not silently capped serving quantities", () => {
  const product = { id: "m", name: "Mutton curry cuts 100g", priceCents: 1000, vendorId: "v", merchant: "Fixture butcher", category: "grocery", proposalOnly: false, priceConfirmed: true, stockRemaining: 1000 };
  const large = buildMealPlan(readMealRequest("everything for a mutton curry for twenty")!, [product]);
  assert.equal(large.stores.length, 0);
  assert.ok(large.missing.some(i => i.reason === "quantity_unavailable"));
  const short = buildMealPlan(readMealRequest("everything for a mutton curry for eight")!, [{ ...product, name: "Mutton curry cuts 1kg", stockRemaining: 1 }]);
  assert.equal(short.stores.length, 0);
  assert.ok(short.missing.some(i => i.reason === "quantity_unavailable"));
});
