import assert from "node:assert/strict";
import test from "node:test";

/**
 * The Food Lover's Market proposal range exists to show what Noah does with a
 * full supermarket. A recipe it cannot fill would be demonstrated as a gap,
 * so every recipe in the library is held to this range: every ingredient,
 * every protein, and every meat line again when the customer asks for halaal.
 *
 * And the range is a proposal: invented, indicative, never presented as the
 * store's own confirmed prices.
 */

const { FOODLOVERS_ITEMS } = await import("../scripts/foodlovers-catalogue");
const { RECIPES } = await import("../lib/recipes");
const { buildMealPlan, planSummary, readMealRequest } = await import("../lib/meal-plans");
const { isAisle } = await import("../lib/aisles");

const catalogue = FOODLOVERS_ITEMS.map((i) => ({
  id: i.id, name: i.name, priceCents: Math.round(i.price * 100), vendorId: "fl", merchant: "Food Lover's Market",
  category: "grocery", proposalOnly: true, priceConfirmed: false,
}));

test("the range is well formed: unique ids, real aisles, sane prices", () => {
  const ids = FOODLOVERS_ITEMS.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, "two products share an id");
  for (const item of FOODLOVERS_ITEMS) {
    assert.ok(isAisle(item.aisle), `${item.name} is in an aisle that does not exist: ${item.aisle}`);
    assert.ok(item.price >= 5 && item.price < 1000, `${item.name} has an implausible price`);
    assert.match(item.id, /^fl_[a-z0-9_]+$/);
  }
  assert.ok(FOODLOVERS_ITEMS.length >= 200, "the range is meant to be a full supermarket");
});

test("every recipe Noah knows can be filled from this range, for every protein it is made with", () => {
  for (const recipe of RECIPES) {
    for (const protein of recipe.proteins ?? [recipe.defaultProtein ?? "chicken"]) {
      const plan = buildMealPlan({
        dishes: [{ recipe, protein }], recipe, people: 6, wantsMethod: true,
        options: { halaal: false, dessert: false, protein },
      }, catalogue);
      const missing = plan.missing.map((m) => m.item);
      assert.deepEqual(missing, [], `${recipe.id} (${protein}) is missing ${missing.join(", ")}`);
      assert.ok(plan.recipes[0].steps.length >= 4, `${recipe.id} has no method`);
    }
  }
});

test("asked for halaal, every meat line is filled by a product the store names halaal, or none at all", () => {
  for (const recipe of RECIPES) {
    const protein = recipe.defaultProtein ?? "chicken";
    const plan = buildMealPlan({
      dishes: [{ recipe, protein }], recipe, people: 6, wantsMethod: false,
      options: { halaal: true, dessert: false, protein },
    }, catalogue);
    const items = plan.stores.flatMap((s) => s.items);
    for (const item of items.filter((i) => i.halaalNamed)) {
      assert.match(item.name, /\bhal+a+l\b/i, `${recipe.id}: ${item.name} was offered as halaal`);
    }
    // Pork has no halaal version, and must be named missing, never swapped.
    for (const m of plan.missing) assert.equal(m.reason, "halaal_unverified", `${recipe.id}: ${m.item} vanished for another reason`);
  }
});

test("a proposal store is a pilot proposal: shown in full, with every price marked indicative", () => {
  const plan = buildMealPlan(readMealRequest("lasagne and malva pudding for 8")!, catalogue);
  assert.equal(plan.stores.length, 1);
  assert.equal(plan.stores[0].proposalOnly, true);
  assert.ok(plan.stores[0].items.every((i) => i.indicative), "an invented price was shown as confirmed");
  assert.match(plan.notes.join(" "), /Food Lover's Market is a pilot proposal: its prices are indicative and it can't take orders on NOWWW yet/);
  // Noah prefixes "Here's how to make it" when asked for a method; the
  // summary must not say "Here's" a second time.
  assert.doesNotMatch(planSummary(plan), /Here's/);
  assert.match(planSummary(plan), /none of these stores can take an order here yet\.$/);
});
