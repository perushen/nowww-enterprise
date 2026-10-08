import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { readMealRequest } from "../lib/meal-plans";
import { readNoahConstraints } from "../lib/noah-constraints";

const benchmark = JSON.parse(readFileSync(new URL("../benchmarks/noah/scenarios.json", import.meta.url), "utf8"));
for (const scenario of benchmark.scenarios.filter((s: { gate: string }) => s.gate === "automated-parser")) {
  test(`${scenario.id}: ${scenario.request}`, () => {
    const expected = scenario.expected;
    const constraints = readNoahConstraints(scenario.request);
    switch (scenario.kind) {
      case "meal": {
        const meal = readMealRequest(scenario.request);
        assert.ok(meal, "a meal intent must produce a typed plan request");
        assert.equal(meal.recipe.id, expected.recipe);
        assert.equal(meal.people, expected.people);
        break;
      }
      case "budget": assert.deepEqual(constraints.budget, { ...expected, currency: "ZAR" }); break;
      case "invalid-budget": assert.equal(constraints.invalidBudget, true); assert.equal(constraints.budget, undefined); break;
      case "dietary": assert.deepEqual(constraints.dietary, expected); break;
      case "merchant": assert.deepEqual(constraints.merchant, expected); break;
      default: assert.fail("Unknown automated benchmark contract");
    }
  });
}
