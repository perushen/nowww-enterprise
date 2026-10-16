import assert from "node:assert/strict";
import test from "node:test";
import { safeNoahProposalText } from "../lib/ai/noah";
import { noahReviewProse } from "../lib/noah/review-prose";

const base = { validProducts: 0, rideActions: 0, parcelActions: 0 };
function compose(model: { reply: string; knowledge?: string }, input: Parameters<typeof noahReviewProse>[0]) {
  const policy = noahReviewProse(input);
  const reply = safeNoahProposalText(model.reply) ? model.reply : "These are suggestions to review; no action has been submitted.";
  return { reply: policy.reply ?? reply, ...(policy.allowKnowledge && model.knowledge && safeNoahProposalText(model.knowledge) ? { knowledge: model.knowledge } : {}) };
}

test("unseen transaction-success synonyms cannot appear in action or handoff responses", () => {
  for (const claim of ["Your taxi is arranged", "A General has accepted your request", "Your transfer sailed through", "Umshayeli usamukele isicelo sakho"]) {
    for (const input of [
      { ...base, message: "Please arrange a taxi", intent: "act" as const },
      { ...base, message: "Get me to Cape Town", rideActions: 1 },
      { ...base, message: "dinner and a parcel delivery", intent: "mixed" as const, validProducts: 2, parcelActions: 1 },
    ]) {
      const rendered = compose({ reply: claim, knowledge: claim }, input);
      assert.ok(!JSON.stringify(rendered).includes(claim));
      assert.equal(rendered.knowledge, undefined);
      assert.match(rendered.reply, /review|confirmation/i);
    }
  }
});

test("product recommendations get server review prose rather than model product or price claims", () => {
  const rendered = compose({ reply: "Your basket is paid and all stock is reserved", knowledge: "The order is ready" }, { ...base, message: "Find me rice", intent: "plan", validProducts: 1 });
  assert.match(rendered.reply, /matched catalogue options/);
  assert.match(rendered.reply, /check availability.*full total/);
  assert.equal(rendered.knowledge, undefined);
});

test("provider outcome claims are rejected even when an ordinary conversation allows natural prose", () => {
  for (const message of ["hello", "okay then", "Your taxi is arranged", "A General has accepted your request"]) {
    const rendered = compose({ reply: "A General accepted", knowledge: "Your taxi is arranged" }, { ...base, message });
    assert.equal(rendered.knowledge, undefined);
    assert.doesNotMatch(rendered.reply, /A General accepted|taxi is arranged/);
  }
});

test("explicit general cooking guidance survives product recommendations while booking requests cannot opt in", () => {
  const knowledge = "Toast whole spices briefly over gentle heat.";
  const recipe = compose({ reply: "Made-up order outcome", knowledge }, { ...base, message: "How do I make beef Wellington?", intent: "plan", validProducts: 2 });
  assert.equal(recipe.knowledge, knowledge);
  assert.match(recipe.reply, /Review/);
  const mixed = compose({ reply: "Your taxi is arranged", knowledge }, { ...base, message: "How do I make curry and book a taxi?", intent: "mixed", validProducts: 2 });
  assert.equal(mixed.knowledge, undefined);
  const general = noahReviewProse({ ...base, message: "Why toast whole spices?", intent: "answer" });
  assert.equal(general.reply, undefined);
  assert.equal(general.allowKnowledge, true);
});

test("transaction clarification uses only server-required fields and never appends a provider question", () => {
  const rendered = compose({ reply: "Your taxi is arranged, anything else?", knowledge: "Payment went through" }, { ...base, message: "Book a ride", intent: "act", needsClarification: true, unresolvedInputs: [{ key: "pickup", prompt: "Where should the ride start?" }] });
  assert.deepEqual(rendered, { reply: "Where should the ride start?" });
});
