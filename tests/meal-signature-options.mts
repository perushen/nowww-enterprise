import assert from "node:assert/strict";
import test from "node:test";
import { buildMealPlan, mealPantryIngredients, readMealFollowUp, readMealRequest, type MealRequest, type PlanProduct } from "../lib/meal-plans";
import type { RecipeOptions } from "../lib/recipes";

// Entirely synthetic catalogue: prices/stock are fixture values, not supplier
// evidence. These pure tests do not use a merchant, payment or database API.
let nextId = 0;
function product(name: string, priceCents = 1000): PlanProduct {
  return { id: `fixture_${nextId++}`, name, priceCents, vendorId: "synthetic_merchant", merchant: "Synthetic Test Merchant", category: "grocery", proposalOnly: false, priceConfirmed: true, stockRemaining: 100 };
}
const catalogue = [
  product("Mutton curry cuts 1kg"), product("Lamb curry cuts 1kg"), product("Mutton leg 2kg"), product("Leg of lamb 2kg"),
  product("White rice 1kg"), product("White sliced bread 700g"), product("Unsliced white bread 700g"), product("Brown bread 700g"),
  product("Potatoes 2kg"), product("Onions 1kg"), product("Tomatoes 1kg"), product("Ginger and garlic 200g"),
  product("Curry masala 100g"), product("Garam masala 100g"), product("Curry leaves 30g"), product("Dhania 30g"),
  product("Sunflower oil 750ml"), product("Table salt 500g"), product("Häagen-Dazs vanilla ice-cream 500ml"), product("Ready-made malva pudding 500g"),
  product("Beef boerewors 1kg"), product("Mutton chops 1kg"), product("Lamb chops 1kg"), product("Chicken braai pack 2kg"),
  product("Beef rump steak 1kg"), product("Bread rolls 6 pack"), product("Maize meal 2.5kg"), product("Chakalaka 410g"),
  product("Mayonnaise 750g"), product("Lettuce"), product("Braai spice 100g"), product("Charcoal 4kg"), product("Firelighters"),
  product("Coke 2L"), product("Carrots 1kg"), product("White vinegar 750ml"), product("Fresh green chilli 100g"),
];
function request(text: string, options: Partial<RecipeOptions> = {}): MealRequest {
  const parsed = readMealRequest(text);
  assert.ok(parsed, text);
  return { ...parsed, options: { ...parsed.options, ...options }, wantsMethod: true };
}
const items = (plan: ReturnType<typeof buildMealPlan>) => plan.stores.flatMap(store => store.items);
const requirement = (plan: ReturnType<typeof buildMealPlan>, name: string) => items(plan).find(item => item.for === name);

test("rice curry uses actual mutton cuts and sufficient packs with salt included", () => {
  const plan = buildMealPlan(request("mutton curry for eight", { accompaniment: "rice", meatCut: "curry_pieces", dessertChoice: "none" }), catalogue);
  assert.equal(requirement(plan, "Mutton, cubed on the bone")?.quantity, 2);
  assert.equal(requirement(plan, "Rice")?.quantity, 1);
  assert.equal(requirement(plan, "Rice")?.need, "640 g");
  assert.ok(requirement(plan, "Salt"));
  assert.ok(!items(plan).some(item => /bread|lamb/i.test(item.name)));
  assert.match(plan.method!, /Cook the rice/);
  assert.equal(plan.recipes[0].cookMinutes, 100);
});

test("bread accompaniment removes rice and explains its portion assumption", () => {
  const plan = buildMealPlan(request("mutton curry for 8", { accompaniment: "bread", dessertChoice: "none" }), catalogue);
  assert.equal(requirement(plan, "Bread for the curry")?.quantity, 1);
  assert.ok(!requirement(plan, "Rice"));
  assert.ok(!plan.missing.some(item => item.item === "Rice"));
  assert.match(plan.method!, /about two slices per person/);
  assert.match(plan.notes.join(" "), /actual loaf size/);
});

test("bunny choice uses quarter-loaf portions and requires explicitly unsliced bread", () => {
  const selected = request("mutton curry for 8", { accompaniment: "bunny", dessertChoice: "none" });
  const plan = buildMealPlan(selected, catalogue);
  assert.equal(requirement(plan, "Unsliced white bread")?.quantity, 2);
  assert.match(requirement(plan, "Unsliced white bread")!.name, /^Unsliced/);
  assert.ok(!requirement(plan, "Rice"));
  assert.match(plan.method!, /one quarter per person/);
  const noUnsliced = buildMealPlan(selected, catalogue.filter(row => !/^Unsliced/.test(row.name)));
  assert.ok(noUnsliced.missing.some(item => item.item === "Unsliced white bread"));
});

test("leg choice requires actual mutton leg and never substitutes lamb or curry pieces", () => {
  const selected = request("mutton curry for 8", { meatCut: "leg", accompaniment: "rice" });
  const plan = buildMealPlan(selected, catalogue);
  assert.equal(requirement(plan, "Mutton leg for curry")?.name, "Mutton leg 2kg");
  assert.equal(requirement(plan, "Mutton leg for curry")?.quantity, 1);
  assert.equal(plan.recipes[0].prepMinutes, 35);
  assert.match(plan.method!, /selected leg for curry/);
  const unavailable = buildMealPlan(selected, catalogue.filter(row => row.name !== "Mutton leg 2kg"));
  assert.ok(unavailable.missing.some(item => item.item === "Mutton leg for curry"));
  assert.ok(!items(unavailable).some(item => /leg|curry cuts/i.test(item.name)));
  const pieces = buildMealPlan(request("mutton curry for 8", { meatCut: "curry_pieces" }), catalogue.filter(row => !/^Mutton/.test(row.name)));
  assert.ok(pieces.missing.some(item => item.item === "Mutton, cubed on the bone"));
  assert.ok(!items(pieces).some(item => /lamb/i.test(item.name)));
});

test("a leg choice for another protein is clarified rather than silently ignored", () => {
  const plan = buildMealPlan(request("chicken curry for 8", { meatCut: "leg" }), catalogue);
  assert.match(plan.constraintIssue!, /confirm the meat and cut/);
  assert.deepEqual(plan.stores, []);
});

test("ready-made ice cream and malva are separate scaled choices without scratch ingredients", () => {
  const ice = buildMealPlan(request("mutton curry for 8", { dessertChoice: "ice_cream" }), catalogue);
  assert.equal(requirement(ice, "Ice cream")?.quantity, 3);
  assert.match(requirement(ice, "Ice cream")!.name, /Häagen-Dazs/);
  assert.ok(!items(ice).some(item => /malva|custard|egg|flour/i.test(item.name)));
  assert.match(ice.method!, /150 ml per person/);
  const malva = buildMealPlan(request("mutton curry for 8 with malva", { dessertChoice: "malva" }), catalogue);
  assert.equal(requirement(malva, "Ready-made malva pudding")?.quantity, 2);
  assert.ok(!items(malva).some(item => /ice.cream|custard|egg|flour/i.test(item.name)));
  assert.equal(malva.recipes.length, 1);
  assert.match(malva.method!, /follow its packaging/i);
});

test("no-dessert choice overrides a previous generic or incidental dessert request", () => {
  const plan = buildMealPlan(request("mutton curry for 8 with malva and dessert", { dessert: true, dessertChoice: "none" }), catalogue);
  assert.ok(!items(plan).some(item => /malva|ice.cream|custard/i.test(item.name)));
  assert.ok(!plan.missing.some(item => /malva|custard|cream|egg|flour/i.test(item.item)));
  assert.equal(plan.recipes.length, 1);
  assert.doesNotMatch(plan.title, /dessert|malva/i);
});

test("selected braai meats and sides replace defaults with sufficient quantities", () => {
  const plan = buildMealPlan(request("braai for twelve", { braaiMeats: ["boerewors", "mutton_chops"], braaiSides: ["pap", "green_salad"], dessertChoice: "ice_cream" }), catalogue);
  assert.equal(requirement(plan, "Boerewors")?.quantity, 3);
  assert.equal(requirement(plan, "Mutton chops")?.quantity, 3);
  assert.equal(requirement(plan, "Maize meal for pap")?.quantity, 1);
  assert.ok(requirement(plan, "Tomatoes"));
  assert.ok(requirement(plan, "Lettuce"));
  assert.ok(requirement(plan, "Salt"));
  assert.ok(!items(plan).some(item => /lamb|chicken|bread|mayonnaise|chakalaka/i.test(item.name)));
  assert.doesNotMatch(plan.method!, /Chicken goes|Boil the potatoes|selected bread rolls/);
  assert.match(plan.method!, /selected chops/);
  assert.match(plan.notes.join(" "), /400 g raw meat/);
});

test("one braai meat scales as the main protein without unchosen sides", () => {
  const plan = buildMealPlan(request("braai for 8", { braaiMeats: ["chicken"], braaiSides: [], dessertChoice: "none" }), catalogue);
  assert.equal(requirement(plan, "Chicken pieces")?.quantity, 2);
  assert.equal(requirement(plan, "Chicken pieces")?.need, "3,2 kg");
  assert.ok(!items(plan).some(item => /boerewors|chops|maize|bread|tomato|mayonnaise/i.test(item.name)));
  assert.match(plan.method!, /food thermometer/);
  assert.doesNotMatch(plan.method!, /Boerewors takes|selected chops|Make the pap/);
});

test("owned pantry essentials remain excluded and weekdays do not invalidate chosen portions", () => {
  const selected = request("mutton curry for Sunday for 8, I already have rice and oil and salt", { accompaniment: "rice" });
  const plan = buildMealPlan(selected, catalogue);
  assert.equal(plan.people, 8);
  assert.equal(plan.constraintIssue, undefined);
  assert.ok(!items(plan).some(item => /rice|oil|salt/i.test(item.name)));
  assert.match(plan.method!, /salt/);
  assert.deepEqual(mealPantryIngredients("For eight people, rice. I already have oil and salt"), ["oil", "salt"]);
  assert.deepEqual(mealPantryIngredients("I don't already have oil"), []);
});

test("bunny sambal method is optional and its ancillary ingredients are represented", () => {
  const plan = buildMealPlan(request("mutton bunny chow for 8"), catalogue);
  assert.ok(requirement(plan, "Unsliced white bread"));
  assert.ok(requirement(plan, "Vinegar for sambals"));
  assert.ok(requirement(plan, "Fresh chilli for sambals"));
  assert.match(plan.method!, /optional carrot sambals/);
  assert.equal(plan.recipes[0].cookMinutes, 110);
});

test("product punctuation normalisation does not weaken processed-food exclusions", () => {
  const plan = buildMealPlan(request("mutton curry for 8"), catalogue.filter(row => !row.name.startsWith("Tomatoes")).concat(product("Sun-dried tomatoes 500g")));
  assert.ok(plan.missing.some(item => item.item === "Tomatoes"));
  assert.ok(!items(plan).some(item => /Sun-dried/.test(item.name)));
});

test("Umkomaas curry for 33 keeps its serving count on a rice follow-up and chooses confirmed capacity", () => {
  const history = ["Plan mutton curry for 33 people in Umkomaas."];
  const revised = readMealFollowUp("With rice please.", history);
  assert.ok(revised);
  assert.equal(revised.people, 33);
  const unconfirmed = { ...product("White rice 1kg", 20), priceConfirmed: false };
  const short = { ...product("White rice 1kg", 30), stockRemaining: 2 };
  const payable = { ...product("White rice 2kg", 2000), vendorId: "verified_rice_shop", merchant: "Synthetic Rice Shop", stockRemaining: 2 };
  const matching = catalogue.filter((row) => !/^White rice/.test(row.name));
  const plan = buildMealPlan(revised, [...matching, unconfirmed, short, payable]);
  assert.equal(plan.people, 33);
  assert.equal(plan.recipes[0].serves, 33);
  assert.equal(requirement(plan, "Mutton, cubed on the bone")?.quantity, 9);
  assert.equal(requirement(plan, "Rice")?.productId, payable.id);
  assert.equal(requirement(plan, "Rice")?.need, "2,6 kg");
  assert.equal(requirement(plan, "Rice")?.quantity, 2);
  assert.equal(requirement(plan, "Rice")?.indicative, undefined);

  const indicative = buildMealPlan(revised, [...matching, unconfirmed, short]);
  assert.equal(requirement(indicative, "Rice")?.indicative, true);
  assert.match(indicative.notes.join(" "), /prices haven't been confirmed/);
  const unavailable = buildMealPlan(revised, [...matching, short]);
  assert.equal(unavailable.missing.find((item) => item.item === "Rice")?.reason, "quantity_unavailable");
});

test("an indicative match at a fully stocked first store does not hide a confirmed pack elsewhere", () => {
  const selected = request("mutton curry for 33 people in Umkomaas");
  const matching = catalogue.filter((row) => !/^White rice/.test(row.name));
  const indicative = { ...product("White rice 1kg", 25), priceConfirmed: false };
  const confirmed = { ...product("White rice 2kg", 2000), vendorId: "verified_rice_shop", merchant: "Synthetic Rice Shop" };
  assert.equal(requirement(buildMealPlan(selected, [...matching, indicative, confirmed]), "Rice")?.productId, confirmed.id);
});
