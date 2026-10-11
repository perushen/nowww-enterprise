import assert from "node:assert/strict";
import test from "node:test";

// Existing server test seam: every provider response is synthetic. No token,
// external request, order, payment or customer message is created here.
process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
process.env.GOOGLE_CLOUD_PROJECT = "synthetic-noah-constraint-tests";
let providerContents = "";
Object.assign(globalThis, { vertexClient: { models: { generateContent: async (input: { contents: string }) => {
  providerContents = input.contents;
  return { text: JSON.stringify({ reply: "Here is a catalogue option to review.", picks: [{ productId: "peanuts", quantity: 1 }], services: [], needsClarification: false }) };
} } } });

const { proposeFromCatalogue } = await import("../lib/ai/noah");
const { noahConstraintsFromTurns, readNoahConstraints } = await import("../lib/noah-constraints");
const catalogue = [{ id: "peanuts", name: "Peanuts 500g", priceCents: 12000, vendorId: "other", merchant: "Other merchant", category: "grocery", proposalOnly: false, priceConfirmed: true, servedHot: false }];
const interveningTurns = ["first unrelated turn", "second unrelated turn", "third unrelated turn", "fourth unrelated turn", "fifth unrelated turn"];

async function expectRefusal(requirement: string, later = interveningTurns) {
  const answer = await proposeFromCatalogue("show snacks", [requirement, ...later], catalogue);
  assert.ok(answer);
  assert.deepEqual(answer.products, []);
  assert.deepEqual(answer.picks, []);
  assert.equal(answer.needsClarification, true);
  return answer;
}

test("ordinary model suggestions still return the original catalogue product and price", async () => {
  const answer = await proposeFromCatalogue("show snacks", [], catalogue);
  assert.ok(answer);
  assert.equal(answer.products[0], catalogue[0]);
  assert.equal(answer.products[0].priceCents, 12000);
  assert.deepEqual(answer.picks, [{ productId: "peanuts", quantity: 1 }]);
});

test("an early allergy survives provider context trimming and rejects unverified model picks", async () => {
  const answer = await expectRefusal("I am allergic to peanuts");
  assert.match(answer.reply, /dietary requirements/);
  assert.ok(!providerContents.includes("I am allergic to peanuts"), "the provider context cap was removed rather than separating validation");
  assert.ok(providerContents.includes("first unrelated turn"));
  assert.ok(providerContents.endsWith("show snacks"));
});

test("an early spending limit survives provider context trimming", async () => {
  const answer = await expectRefusal("under R10");
  assert.match(answer.reply, /doesn't fit/);
});

test("an early required merchant survives provider context trimming", async () => {
  const answer = await expectRefusal("snacks from Required merchant");
  assert.match(answer.reply, /Required merchant/);
});

test("kosher is unsupported and cannot become an unrestricted model selection", async () => {
  assert.equal(readNoahConstraints("kosher snacks").dietary?.unresolved, true);
  const answer = await proposeFromCatalogue("kosher snacks", [], catalogue);
  assert.ok(answer);
  assert.deepEqual(answer.products, []);
  assert.deepEqual(answer.picks, []);
  assert.equal(answer.needsClarification, true);
});

test("later supported allergen exclusions do not clear an earlier unsupported kosher requirement", async () => {
  const turns = ["kosher snacks", ...interveningTurns, "without milk"];
  const constraints = noahConstraintsFromTurns(turns);
  assert.equal(constraints.dietary?.unresolved, true);
  assert.deepEqual(constraints.dietary?.avoid, ["milk"]);
  await expectRefusal("kosher snacks", [...interveningTurns, "without milk"]);
});

test("a named allergen can still resolve a previously unspecified allergy", () => {
  const constraints = noahConstraintsFromTurns(["I have an allergy", "without milk"]);
  assert.equal(constraints.dietary?.unresolved, undefined);
  assert.deepEqual(constraints.dietary?.avoid, ["milk"]);
});
