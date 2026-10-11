import { halalEvidence } from "./helpers/catalogue-evidence";
import assert from "node:assert/strict";
import test from "node:test";

const { readNoahConstraints, fitsNoahBudget, noahConstraintsFromTurns } = await import("../lib/noah-constraints");
const { readMealRequest, readMealFollowUp, buildMealPlan, planSummary } = await import("../lib/meal-plans");
const { createNoahReview } = await import("../lib/noah-review");
const { noahForWhatsApp } = await import("../lib/messaging/whatsapp-noah");
const product = (id: string, name: string, merchant: string, priceCents = 10000) => ({
  id, name, merchant, priceCents, vendorId: merchant, category: "GROCERY", proposalOnly: false, priceConfirmed: true, dietaryEvidence: halalEvidence,
});

test("South African budget notation preserves cents and strict versus inclusive limits", () => {
  for (const amount of ["R1,500", "R1 500", "R1500", "ZAR 1500"]) {
    assert.deepEqual(readNoahConstraints(`braai for 12 under ${amount}`).budget,
      { maximumCents: 150000, inclusive: false, currency: "ZAR" });
  }
  assert.equal(readNoahConstraints("under R600,50").budget?.maximumCents, 60050);
  assert.equal(readNoahConstraints("at most R0").budget?.maximumCents, 0);
  assert.equal(readNoahConstraints("my spending limit is R600").budget?.maximumCents, 60000);
  assert.equal(fitsNoahBudget(60000, readNoahConstraints("under R600").budget!), false);
  assert.equal(fitsNoahBudget(60000, readNoahConstraints("at most R600").budget!), true);
  assert.equal(readNoahConstraints("braai for 12").budget, undefined);
});

test("a customer's hometown is not misread as a required merchant", () => {
  assert.equal(readNoahConstraints("I'm from Durban").merchant, undefined);
  assert.equal(readNoahConstraints("I am from Durban and need milk").merchant, undefined);
  assert.equal(readNoahConstraints("rice from Copper Chimney for collection").merchant?.name, "Copper Chimney");
});

test("unreadable or foreign currency limits fail closed instead of losing the limit", () => {
  for (const text of ["under R600.999", "under R99999999999999", "under R six hundred", "under USD600", "under $600"]) {
    assert.equal(readNoahConstraints(text).invalidBudget, true, text);
  }
  const turns = noahConstraintsFromTurns(["under R600.999", "at most R700"]);
  assert.equal(turns.invalidBudget, undefined);
  assert.equal(turns.budget?.maximumCents, 70000);
});

test("Sunday Braai is a required meat merchant, not an extra recipe or a similar store", () => {
  const request = readMealRequest("Durban mutton curry for eight, halal meat from Sunday Braai, medium spice, rice included; give me cooking steps")!;
  assert.deepEqual(request.dishes.map(d => d.recipe.id), ["curry"]);
  assert.equal(request.people, 8);
  assert.equal(request.options.halaal, true);
  assert.deepEqual(request.constraints?.merchant, { name: "Sunday Braai", scope: "meat" });
  const plan = buildMealPlan(request, [
    product("wrong", "Halal mutton curry cuts 1kg", "Sunday Braai Express", 100),
    product("right", "Halal mutton curry cuts 1kg", "Sunday Braai", 20000),
    product("rice", "Rice 2kg", "Corner Grocer", 4000),
  ]);
  assert.ok(plan.stores.flatMap(s => s.items).some(i => i.productId === "right"));
  assert.ok(!plan.stores.flatMap(s => s.items).some(i => i.productId === "wrong"));
  assert.ok(plan.stores.flatMap(s => s.items).some(i => i.productId === "rice"));
});

test("an unavailable named merchant produces a visible gap without buying meat elsewhere", () => {
  const plan = buildMealPlan(readMealRequest("halal mutton curry for 8 with meat from Sunday Braai")!, [
    product("elsewhere", "Halal mutton curry cuts 1kg", "Other Butchery"),
    product("rice", "Rice 2kg", "Corner Grocer"),
  ]);
  assert.ok(!plan.stores.flatMap(s => s.items).some(i => i.productId === "elsewhere"));
  assert.ok(plan.missing.some(i => /mutton/i.test(i.item)));
  assert.match(plan.notes.join(" "), /haven't substituted another merchant/);
  const all = buildMealPlan(readMealRequest("braai for 4 from Missing Market")!, [product("charcoal", "Charcoal 4kg", "Other Market")]);
  assert.equal(all.stores.length, 0);
});

test("budget, merchant and halal requirements survive serving changes and explicit updates", () => {
  const first = "halal mutton curry for eight with meat from Sunday Braai, under R600";
  const larger = readMealFollowUp("make it for 12", [first])!;
  assert.equal(larger.people, 12);
  assert.equal(larger.constraints?.budget?.maximumCents, 60000);
  assert.equal(larger.constraints?.merchant?.name, "Sunday Braai");
  assert.equal(larger.options.halaal, true);
  const changed = readMealFollowUp("keep it at most R800", [first, "make it for 12"])!;
  assert.equal(changed.people, 12);
  assert.equal(changed.constraints?.budget?.maximumCents, 80000);
  assert.equal(changed.constraints?.merchant?.name, "Sunday Braai");
  assert.equal(readMealFollowUp("a ride home", [first]), null);
});

test("an over-budget meal cannot create a review draft or a WhatsApp payment link", () => {
  const plan = buildMealPlan(readMealRequest("braai for 12 under R100")!, [
    product("meat", "Beef boerewors 1kg", "Butchery", 15000),
  ]);
  assert.match(plan.constraintIssue!, /matched items alone cost/);
  assert.equal(planSummary(plan), plan.constraintIssue);
  assert.equal(createNoahReview({ plan }), null);
  const text = noahForWhatsApp({ reply: "Ready to pay", plan }, "https://nowww.invalid", "https://nowww.invalid/unsafe-review");
  assert.doesNotMatch(text, /Ready to pay|Review and pay|unsafe-review/);
});

test("an affordable partial match never claims the full meal or delivery fits the spending limit", () => {
  const plan = buildMealPlan(readMealRequest("braai for 4 under R600")!, [product("charcoal", "Charcoal 4kg", "Grocer", 6000)]);
  assert.equal(plan.constraintIssue, undefined);
  assert.ok(plan.missing.length > 0);
  assert.match(plan.notes.join(" "), /delivery and any other fees still need to be checked/i);
  assert.doesNotMatch(planSummary(plan), /within.*budget|complete.*meal/i);
});
