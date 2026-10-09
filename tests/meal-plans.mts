import { halalEvidence } from "./helpers/catalogue-evidence";
import assert from "node:assert/strict";
import test from "node:test";

/**
 * Noah's meal plans. What must never happen: meat offered as halaal that
 * nobody said was halaal, a quantity that ignores the number of people, a
 * product invented to fill a gap, or a missing ingredient quietly dropped.
 */

const { readMealRequest, readMealFollowUp, buildMealPlan, buildListPlan, readShoppingList, packSize, planSummary } = await import("../lib/meal-plans");

let n = 0;
const p = (name: string, priceCents: number, vendorId = "butcher", over: Record<string, unknown> = {}) => ({
  id: `p${n++}`, name, priceCents, vendorId, merchant: vendorId === "butcher" ? "Test Butchery" : vendorId === "grocer" ? "Test Grocer" : "Test Bakery",
  category: "Grocery", proposalOnly: false, priceConfirmed: true, ...(/\bhal+a+l\b/i.test(name) ? { dietaryEvidence: halalEvidence } : {}), ...over,
});

const catalogue = [
  p("Beef boerewors 1kg", 12999),
  p("Halaal beef boerewors 1kg", 13999),
  p("Lamb chops 1kg", 22999),
  p("Halal lamb chops 500g", 12999),
  p("Chicken braai pack 2kg", 15999),
  p("Bread rolls 6 pack", 2499, "bakery"),
  p("Unsliced white bread 700g", 1899, "bakery"),
  p("Maize meal 2.5kg", 4299, "grocer"),
  p("Chakalaka 410g", 1999, "grocer"),
  p("Potatoes 2kg", 3499, "grocer"),
  p("Tomatoes 1kg", 2699, "grocer"),
  p("Onions 1kg", 2199, "grocer"),
  p("Mutton curry cuts 1kg", 18999, "butcher"),
  p("Halaal mutton curry cuts 1kg", 19999, "butcher"),
  p("Rajah curry masala 100g", 3299, "grocer"),
  p("Sunflower oil 750ml", 3999, "grocer"),
  p("Charcoal 4kg", 5999, "grocer"),
  p("Coke 2L", 2899, "grocer"),
  p("Malva pudding", 5999, "bakery"),
  p("Vanilla ice cream 2L", 5499, "grocer"),
  p("Tomato sauce 700ml", 2599, "grocer"),
  p("Preview-only lamb chops 1kg", 100, "preview", { proposalOnly: true }),
];

test("owned rice and oil remain in recipe instructions but are excluded from purchase requirements", () => {
  const request = readMealRequest("Get me everything for a mutton curry for eight people, but I already have rice and oil")!;
  const plan = buildMealPlan(request, [...catalogue, p("Rice 2kg", 3999, "grocer")]);
  const requirements = [...plan.missing.map(item => item.item), ...plan.stores.flatMap(store => store.items.map(item => item.for))];
  assert.equal(plan.people, 8);
  assert.ok(!requirements.includes("Rice"));
  assert.ok(!requirements.includes("Cooking oil"));
  assert.ok(requirements.includes("Potatoes"));
  assert.match(plan.notes.join(" "), /already have.*cooking oil.*rice/i);
  assert.match(plan.method!, /rice|oil/i);
});

test("owned pantry ingredients survive serving changes and are reset for a new recipe", () => {
  const history = ["mutton curry for 8", "but I already have rice and oil"];
  const request = readMealFollowUp("make it for 10", history)!;
  assert.equal(request.people, 10);
  const plan = buildMealPlan(request, []);
  assert.ok(!plan.missing.some(item => ["Rice", "Cooking oil"].includes(item.item)));
  assert.match(plan.notes.join(" "), /enough for 10/);
  assert.ok(buildMealPlan(readMealRequest("mutton curry for 4")!, []).missing.some(item => item.item === "Rice"));
});

test("owned ingredient phrases do not discard a different ingredient or a partial quantity", () => {
  for (const owned of ["tomato paste", "ginger", "100g rice", "no rice"]) {
    const plan = buildMealPlan(readMealRequest(`mutton curry for 8, I already have ${owned}`)!, []);
    assert.ok(plan.missing.some(item => item.item === "Tomatoes"));
    assert.ok(plan.missing.some(item => item.item === "Ginger and garlic"));
    assert.ok(plan.missing.some(item => item.item === "Rice"));
  }
  const negative = buildMealPlan(readMealRequest("mutton curry for 8, I don't already have rice")!, []);
  assert.ok(negative.missing.some(item => item.item === "Rice"));
  const more = buildMealPlan(readMealRequest("mutton curry for 8, I already have rice and oil but buy potatoes")!, []);
  assert.ok(more.missing.some(item => item.item === "Potatoes"));
});

test("unsupported headcounts never become silently reduced or rounded baskets", () => {
  for (const count of ["100", "1000", "0", "-2", "6.5", "1,000", "fourteen people", "six or eight"]) {
    const request = readMealRequest(`mutton curry for ${count}`)!;
    assert.ok(request, count);
    const plan = buildMealPlan(request, catalogue);
    assert.match(plan.constraintIssue!, /whole number from 1 to 60/, count);
    assert.deepEqual(plan.stores, []);
    assert.deepEqual(plan.recipes, []);
  }
  assert.ok(buildMealPlan(readMealRequest("braai for thirteen")!, catalogue).constraintIssue);
  for (const count of ["2 families", "twenty five people", "one hundred people", "7 days"]) {
    assert.ok(buildMealPlan(readMealRequest(`braai for ${count}`)!, catalogue).constraintIssue, count);
  }
  assert.ok(buildMealPlan(readMealFollowUp("actually make it for six or eight", ["braai for 4"])!, catalogue).constraintIssue);
  const follow = readMealFollowUp("make it for 100", ["braai for 8"])!;
  assert.equal(follow.people, 100);
  assert.ok(buildMealPlan(follow, catalogue).constraintIssue);
  const corrected = readMealFollowUp("make it for 12", ["braai for 100"])!;
  assert.equal(corrected.people, 12);
  assert.equal(buildMealPlan(corrected, catalogue).constraintIssue, undefined);
});

test("untranslated serving phrases need clarification while a genuine default is disclosed", () => {
  const af = buildMealPlan(readMealRequest("Ek soek alles vir n braai vir tien mense")!, catalogue);
  assert.match(af.constraintIssue!, /confirm the number/);
  assert.deepEqual(af.stores, []);
  const normal = buildMealPlan(readMealRequest("braai tonight")!, catalogue);
  assert.equal(normal.people, 4);
  assert.match(normal.notes.join(" "), /assumed four people/);
});

test("Unicode and slash serving ranges require clarification without treating a cooking time as a range", () => {
  for (const range of ["8–12", "8—12", "8/12", "8 / 12", "eight–twelve"]) {
    const request = readMealRequest(`mutton curry for ${range} people`)!;
    const plan = buildMealPlan(request, catalogue);
    assert.match(plan.constraintIssue!, /confirm the number/, range);
    assert.deepEqual(plan.stores, []);
    const followUp = buildMealPlan(readMealFollowUp(`make it for ${range} people`, ["mutton curry for 4"])!, catalogue);
    assert.match(followUp.constraintIssue!, /confirm the number/, range);
  }
  const valid = buildMealPlan(readMealRequest("mutton curry for 8 people at 12:00")!, catalogue);
  assert.equal(valid.people, 8);
  assert.equal(valid.constraintIssue, undefined);
});

test("the customer's words are read: the meal, how many, halaal, dessert", () => {
  const braai = readMealRequest("braai for 10, halal, need dessert and everything that goes with it")!;
  assert.equal(braai.recipe.id, "braai");
  assert.equal(braai.people, 10);
  assert.equal(braai.options.halaal, true);
  assert.equal(braai.options.dessert, true);

  const bunny = readMealRequest("I want to prepare mutton bunnies for 4, give me everything I need")!;
  assert.equal(bunny.recipe.id, "bunny");
  assert.equal(bunny.people, 4);
  assert.equal(bunny.options.protein, "mutton");
  assert.equal(bunny.options.halaal, false);

  assert.equal(readMealRequest("bread and milk"), null, "an ordinary request became a meal plan");
  assert.equal(readMealRequest("braai tonight")!.people, 4, "no number given should fall back to a small family, not one");
});

test("halaal: only meat with reviewed product evidence is offered, the rest is said to be unverified, never swapped in", () => {
  const plan = buildMealPlan(readMealRequest("braai for 10 halal")!, catalogue);
  const all = plan.stores.flatMap((s) => s.items);
  const meat = all.filter((i) => ["Boerewors", "Lamb chops", "Chicken pieces"].includes(i.for));
  for (const item of meat) assert.match(item.name, /hal+a+l/i, `non-halaal meat was offered in a halaal plan: ${item.name}`);
  assert.ok(meat.every((i) => i.halaalNamed), "halaal meat was not marked as the store's own claim");
  const chicken = plan.missing.find((m) => m.item === "Chicken pieces");
  assert.equal(chicken?.reason, "halaal_unverified", "chicken with no halaal claim should be missing, not swapped");
  assert.match(plan.notes.join(" "), /product-specific halaal evidence/);
});

test("quantities scale with the people and the pack size", () => {
  const plan = buildMealPlan(readMealRequest("braai for 10")!, catalogue);
  const item = (forLine: string) => plan.stores.flatMap((s) => s.items).find((i) => i.for === forLine)!;
  assert.equal(item("Boerewors").quantity, 2);        // 1,5 kg from 1 kg packs
  assert.equal(item("Bread rolls").quantity, 3);      // 15 rolls from packs of 6
  assert.equal(item("Soft drinks").quantity, 4);      // 7 litres from 2 L bottles
  assert.equal(item("Chicken pieces").quantity, 1);   // 2 kg from a 2 kg pack
  assert.equal(item("Boerewors").need, "1,5 kg");

  const four = buildMealPlan(readMealRequest("mutton bunnies for 4")!, catalogue);
  const mutton = four.stores.flatMap((s) => s.items).find((i) => i.for.startsWith("Mutton"))!;
  assert.equal(mutton.quantity, 1);                    // 1 kg for four
  assert.equal(four.stores.flatMap((s) => s.items).find((i) => i.for === "Unsliced white bread")!.quantity, 1); // a quarter each
});

test("every product is a real listing, preview-only stores are never used, and gaps are said", () => {
  const plan = buildMealPlan(readMealRequest("braai for 10, need dessert")!, catalogue);
  const ids = new Set(catalogue.map((c) => c.id));
  for (const s of plan.stores) for (const i of s.items) assert.ok(ids.has(i.productId), "a product was invented");
  assert.ok(!plan.stores.some((s) => s.vendorId === "preview"), "a preview-only store was put in a basket");
  const missingItems = plan.missing.map((m) => m.item);
  assert.ok(missingItems.includes("Firelighters"), "an unlisted item was dropped instead of named");
  assert.ok(missingItems.includes("Custard"));
  assert.ok(!plan.stores.flatMap((s) => s.items).some((i) => /tomato sauce/i.test(i.name)), "tomato sauce was taken for tomatoes");
});

test("the fewest stores are used, each subtotal is its own items, and the split is said", () => {
  const plan = buildMealPlan(readMealRequest("mutton bunny chow for 4")!, catalogue);
  assert.ok(plan.stores.length <= 3);
  for (const s of plan.stores) {
    assert.equal(s.subtotalCents, s.items.reduce((sum, i) => sum + i.quantity * i.unitCents, 0));
  }
  if (plan.stores.length > 1) assert.match(plan.notes.join(" "), /its own order and payment/);
  assert.match(plan.method!, /quarters/);
  assert.match(planSummary(plan), /^Mutton bunny chow for 4\. I found \d+ of the things you'll need/);
});

test("pack sizes are read from names the way South African shops write them", () => {
  assert.deepEqual(packSize("Boerewors 1kg"), { amount: 1, unit: "kg" });
  assert.deepEqual(packSize("Lamb 500g"), { amount: 0.5, unit: "kg" });
  assert.deepEqual(packSize("Maize meal 2,5kg"), { amount: 2.5, unit: "kg" });
  assert.deepEqual(packSize("Coke 2L"), { amount: 2, unit: "litre" });
  assert.deepEqual(packSize("Oil 750ml"), { amount: 0.75, unit: "litre" });
  assert.deepEqual(packSize("Rolls 6 pack"), { amount: 6, unit: "each" });
  assert.equal(packSize("Malva pudding"), null);
});

test("a word inside another word is not a match, and no line is ever silently dropped", async () => {
  const cat = [
    p("Iceberg lettuce", 1799, "grocer"),
    p("Ice bag 2kg", 1999, "grocer"),
  ];
  const plan = buildMealPlan(readMealRequest("braai for 10")!, cat);
  const items = plan.stores.flatMap((s) => s.items);
  assert.equal(items.find((i) => i.for === "Ice")?.name, "Ice bag 2kg", "ice was matched to iceberg lettuce");
  assert.equal(items.find((i) => i.for === "Lettuce")?.name, "Iceberg lettuce");
  const lines = ["Boerewors", "Lamb chops", "Chicken pieces", "Bread rolls", "Maize meal for pap", "Chakalaka", "Potatoes for potato salad", "Mayonnaise", "Tomatoes", "Lettuce", "Braai spice", "Charcoal", "Firelighters", "Soft drinks", "Ice", "Paper plates"];
  const accounted = new Set([...items.map((i) => i.for), ...plan.missing.map((m) => m.item)]);
  for (const line of lines) assert.ok(accounted.has(line), `${line} vanished from the plan`);
});

test("a dish is read with its own protein, and a takeaway is not turned into a shopping trip", () => {
  const two = readMealRequest("lasagne and malva pudding for 8")!;
  assert.deepEqual(two.dishes.map((d) => d.recipe.id), ["lasagne", "malva"]);
  assert.equal(two.people, 8);

  const curry = readMealRequest("lamb curry for six")!;
  assert.equal(curry.recipe.id, "curry");
  assert.equal(curry.dishes[0].protein, "lamb");
  assert.equal(curry.people, 6, "a number in words was ignored");

  assert.equal(readMealRequest("butter chicken for 4")!.recipe.id, "butter-chicken", "butter chicken was read as a plain curry");
  assert.equal(readMealRequest("I want a bunny chow"), null, "a takeaway order became a list of ingredients");
  assert.equal(readMealRequest("potjie on saturday")!.recipe.id, "potjie", "a potjie is always cooked, never bought");

  const how = readMealRequest("how do I make bobotie")!;
  assert.equal(how.recipe.id, "bobotie");
  assert.equal(how.wantsMethod, true);
});

test("a recipe comes with its method, and two dishes share an ingredient once", () => {
  const cat = [p("Onions 2kg", 3499, "grocer"), p("Beef mince 1kg", 11999, "butcher"), p("Spaghetti 500g", 2199, "grocer")];
  const plan = buildMealPlan(readMealRequest("spaghetti bolognese and lasagne for 4")!, cat);
  assert.equal(plan.recipes.length, 2);
  for (const r of plan.recipes) assert.ok(r.steps.length >= 4, `${r.title} came without its steps`);
  const onions = plan.stores.flatMap((s) => s.items).filter((i) => i.for === "Onions");
  assert.equal(onions.length, 1, "an ingredient both dishes use was bought twice");
  assert.equal(onions[0].need, "400 g", "the shared ingredient was not summed across the dishes");
  assert.match(plan.method!, /^Spaghetti bolognese — serves 4/);
});

test("a store that can take an order is used first; a preview store only fills what nobody else lists", () => {
  const cat = [
    p("Beef boerewors 1kg", 12999, "butcher"),
    p("Charcoal 4kg", 5999, "grocer"),
    p("Big Market boerewors 1kg", 9999, "big", { proposalOnly: true, priceConfirmed: false }),
    p("Big Market charcoal 4kg", 4999, "big", { proposalOnly: true, priceConfirmed: false }),
    p("Big Market firelighters 32 pack", 2999, "big", { proposalOnly: true, priceConfirmed: false }),
  ];
  const plan = buildMealPlan(readMealRequest("braai for 6")!, cat);
  const by = (line: string) => plan.stores.find((s) => s.items.some((i) => i.for === line))!;
  assert.equal(by("Boerewors").vendorId, "butcher", "a preview store displaced one that can be paid");
  assert.equal(by("Charcoal").vendorId, "grocer");
  assert.equal(by("Firelighters").vendorId, "big", "the preview store did not fill the gap");
  assert.equal(by("Firelighters").proposalOnly, true);
  assert.equal(plan.stores.at(-1)!.proposalOnly, true, "a preview store was listed before a live one");
  assert.match(plan.notes.join(" "), /is a pilot proposal: its prices are indicative/);
});

test("the cheapest way to cover the need wins, not the cheapest per kilogram", () => {
  const cat = [p("Potatoes 2kg", 3999, "grocer"), p("Potatoes 7kg pocket", 10499, "grocer"), p("Coke 2L", 2999, "grocer"), p("Coke 330ml", 1199, "grocer")];
  const plan = buildMealPlan(readMealRequest("braai for 4")!, cat);
  const item = (line: string) => plan.stores.flatMap((s) => s.items).find((i) => i.for === line)!;
  assert.equal(item("Potatoes for potato salad").name, "Potatoes 2kg", "a 7 kg pocket was bought for 600 g");
  assert.equal(item("Soft drinks").name, "Coke 2L");
});

test("a shopping list is read line by line, the way a person writes one", () => {
  assert.equal(readShoppingList("bread and milk"), null, "two words without a list cue became a list");
  const list = readShoppingList("Hi Noah, I need 2L milk, a dozen eggs, brown bread, 6 apples and 1kg beef mince please")!;
  assert.deepEqual(list.map((l) => l.item), ["milk", "eggs", "brown bread", "apples", "beef mince"]);
  assert.deepEqual(list[0], { item: "milk", amount: 2, unit: "litre" });
  assert.deepEqual(list[1], { item: "eggs", amount: 12, unit: "each" });
  const lines = readShoppingList("- sugar\n- tea\n- maize meal")!;
  assert.equal(lines.length, 3, "a list on separate lines was not read");
});

test("each thing on a list is matched to what the person meant, or named as missing", () => {
  const cat = [
    p("Full Cream Milk 2L", 3699, "grocer"), p("Coconut Milk 400ml", 2799, "grocer"), p("Milk Tart", 6999, "bakery"),
    p("Large Eggs 6s", 2699, "grocer"), p("Large Eggs 18s", 6999, "grocer"),
    p("White Bread 700g", 1999, "bakery"), p("Brown Bread 700g", 1899, "bakery"), p("Bread Rolls 6 pack", 2299, "bakery"),
    p("Royal Gala Apples 1.5kg", 3999, "grocer"), p("Apple Juice 1L", 2699, "grocer"),
  ];
  const plan = buildListPlan(readShoppingList("get me 2L milk, a dozen eggs, bread, brown bread, 6 apples and saffron")!, cat);
  const item = (line: string) => plan.stores.flatMap((s) => s.items).find((i) => i.for === line);
  assert.equal(item("Milk")?.name, "Full Cream Milk 2L", "milk became coconut milk or a milk tart");
  assert.equal(item("Eggs")?.name, "Large Eggs 6s");
  assert.equal(item("Eggs")?.quantity, 2, "a dozen eggs was not two packs of six");
  assert.equal(item("Bread")?.name, "White Bread 700g", "bread became rolls");
  assert.equal(item("Brown bread")?.name, "Brown Bread 700g");
  assert.equal(item("Apples")?.name, "Royal Gala Apples 1.5kg", "apples became apple juice");
  assert.equal(item("Apples")?.quantity, 1, "6 apples became six bags");
  assert.equal(item("Apples")?.sized, false, "a rough count was not flagged to check");
  assert.deepEqual(plan.missing.map((m) => m.item), ["Saffron"], "something not listed was dropped instead of named");
  assert.equal(plan.kind, "list");
  assert.deepEqual(plan.recipes, []);
});

test("a short follow-up changes the meal just asked about, and only that", () => {
  const bobotie = ["how do I make bobotie for 6"];
  const more = readMealFollowUp("actually make it for 10", bobotie)!;
  assert.equal(more.recipe.id, "bobotie");
  assert.equal(more.people, 10);
  assert.equal(more.wantsMethod, true, "the method asked for is still wanted");
  assert.equal(readMealFollowUp("10 people", bobotie)?.people, 10);
  assert.equal(readMealFollowUp("there'll be twelve of us", bobotie)?.people, 12);

  const braai = readMealFollowUp("halaal please, and dessert too", ["mutton bunnies for 4"])!;
  assert.equal(braai.people, 4);
  assert.equal(braai.options.halaal, true);
  assert.equal(braai.options.dessert, true);
  assert.equal(braai.options.protein, "mutton");

  // A request of its own is read as one.
  assert.equal(readMealFollowUp("and some milk for 10", bobotie), null);
  assert.equal(readMealFollowUp("a ride home for 2", bobotie), null);
  assert.equal(readMealFollowUp("thanks", bobotie), null, "nothing changed, so nothing to re-plan");
  // Only the message just before counts.
  assert.equal(readMealFollowUp("for 10", ["how do I make bobotie for 6", "I need a ride to the airport"]), null);
  assert.equal(readMealFollowUp("for 10", []), null);
});
