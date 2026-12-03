import assert from "node:assert/strict";
import test from "node:test";
import { budgetIssue, noahConstraintsFromTurns, readNoahConstraints } from "../lib/noah-constraints";

test("Noah retains all explicit allergens in an Oxford-comma list", () => {
  const { dietary } = readNoahConstraints("I'm allergic to peanuts, dairy, and eggs. I'd like rice.");
  assert.deepEqual(dietary?.avoid, ["peanut", "milk", "egg"]);
});

test("Noah retains a comma-and-conjunction exclusion through the next turn", () => {
  const { dietary } = noahConstraintsFromTurns([
    "Make curry for 33, without dairy, or eggs.",
    "With rice please.",
  ]);
  assert.deepEqual(dietary?.avoid, ["milk", "egg"]);
});

test("Noah does not treat a separate ingredient request as an exclusion", () => {
  const { dietary } = readNoahConstraints("Make it without dairy, and add eggs.");
  assert.deepEqual(dietary?.avoid, ["milk"]);
});

test("Noah keeps list exclusions bounded to complete allergen words", () => {
  const { dietary } = readNoahConstraints("Avoid sesame & soy, and eggplant.");
  assert.deepEqual([...(dietary?.avoid ?? [])].sort(), ["sesame", "soy"]);
});

test("A corrected curry budget never uses the rejected larger amount", () => {
  const brief = "Plan chicken curry for 33 people in Umkomaas, under R1,300.";
  for (const correction of [
    "Actually R900, not R1,300.",
    "Make it ZAR 900,50, not ZAR 1,300.50.",
    "I said R900, not R1,300.",
  ]) {
    const constraints = noahConstraintsFromTurns([brief, correction, "With rice please."]);
    assert.equal(constraints.budget?.maximumCents, correction.includes("900,50") ? 90050 : 90000, correction);
    assert.match(budgetIssue(110000, constraints) ?? "", /I haven't prepared a basket/);
  }
});
