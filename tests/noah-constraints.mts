import assert from "node:assert/strict";
import test from "node:test";
import { noahConstraintsFromTurns, readNoahConstraints } from "../lib/noah-constraints";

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
