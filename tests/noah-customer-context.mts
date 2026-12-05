import assert from "node:assert/strict";
import test from "node:test";
import { applyProfileOperation } from "../lib/noah-customer-profile";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_ALLOW_EXTERNAL_AI: "false", NOWWW_PILOT_MERCHANT_SCOPE: "pilot", NEXT_PUBLIC_APP_URL: "https://nowww.co.za", GOOGLE_CLOUD_PROJECT: "nowww-profile-test", GOOGLE_APPLICATION_CREDENTIALS_JSON: JSON.stringify({ client_email: "fixture@example.invalid", private_key: "synthetic-never-used" }) });
// Synthetic rows only: this fixture is not branch inventory or halal evidence.
const vendorId = "vendor_foodlovers_proposal";
const names = ["Nagiah's mutton curry cuts 1kg", "Potatoes 1kg", "Onions 1kg", "Tomatoes 1kg", "Ginger garlic paste 200g", "Curry masala 200g", "Garam masala 100g", "Curry leaves 20g", "Sunflower oil 1L", "Salt 1kg", "Rice 1kg", "Dhania 30g"];
const rows = names.map((name, index) => ({ id: `context_${index}`, name, price: 100, vendorId, category: "GROCERY", available: true, servedHot: false, priceConfirmed: true, vendor: { id: vendorId, businessName: "Food Lover's Market Context Fixture", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false } }));
rows.push({ ...rows[0], id: "expensive_rice", name: "Premium rice 1kg", price: 150 });
let catalogueReads = 0;
Object.assign(globalThis, { prisma: { product: { findMany: async ({ where }: { where: { available: boolean; vendor: { approvalStatus: string; id: { in: string[] } } } }) => {
  catalogueReads++;
  assert.equal(where.available, true);
  assert.equal(where.vendor.approvalStatus, "APPROVED");
  assert.ok(where.vendor.id.in.includes(vendorId));
  return rows;
} } } });
let sent: string[] = [], modelReply = "";
Object.assign(globalThis, { vertexClient: { models: { generateContent: async ({ contents, config }: { contents: string; config: { systemInstruction: string } }) => {
  sent.push(`${config.systemInstruction}\n${contents}`);
  return { text: modelReply };
} } } });
const { answerFromCatalogue } = await import("../lib/noah-answer");
const now = "2026-10-11T12:00:00.000Z";
const profile = (answers: Record<string, unknown>) => applyProfileOperation(null, { op: "update", enabled: true, answers }, now)!;
const request = "make mutton curry for 4";
const planOf = (answer: Awaited<ReturnType<typeof answerFromCatalogue>>) => { assert.ok("plan" in answer && answer.plan); return answer.plan; };

test("actual catalogue answers enforce saved basket budget and current explicit budget wins", async () => {
  const saved = profile({ budget: 100 });
  const limited = await answerFromCatalogue({ message: request, history: [], profile: saved });
  assert.equal(limited.constraints.budget?.maximumCents, 10000);
  assert.equal(limited.needsClarification, true);
  assert.deepEqual(limited.products, []);
  assert.match(limited.reply, /doesn't fit.*R\s*100/);
  assert.ok(!("plan" in limited));
  const changed = await answerFromCatalogue({ message: `${request} with a budget of R5000`, history: [], profile: saved });
  assert.equal(changed.constraints.budget?.maximumCents, 500000);
  assert.equal(changed.needsClarification, false);
  assert.ok(planOf(changed).stores.length > 0);
  assert.equal(changed.bookingId, null);
  assert.deepEqual(changed.bookings, []);
});

test("saved dietary requirements fail closed without evidence rather than certifying product names", async () => {
  const saved = await answerFromCatalogue({ message: request, history: [], profile: profile({ diet: "halal" }) });
  assert.equal(saved.constraints.dietary?.halal, true);
  assert.deepEqual(saved.products, []);
  assert.deepEqual(planOf(saved).stores, []);
  assert.ok(planOf(saved).missing.some(item => item.reason === "halaal_unverified" || item.reason === "dietary_unverified"));
  const explicit = await answerFromCatalogue({ message: "make vegetarian bean curry for 4", history: [], profile: profile({ diet: "halal" }) });
  assert.equal(explicit.constraints.dietary?.vegetarian, true);
  assert.equal(explicit.constraints.dietary?.halal, undefined);
  assert.deepEqual(planOf(explicit).stores, [], "current mode also needs actual product evidence");
});

test("saved household size is offered as a question and never silently sets a signature basket", async () => {
  const beforeReads = catalogueReads;
  const answer = await answerFromCatalogue({ message: "Get me everything for a mutton curry", history: [], profile: profile({ household: 7 }) });
  assert.equal(answer.needsClarification, true);
  assert.match(answer.reply, /Your usual household is 7; shall we use that today/);
  assert.ok(!("plan" in answer));
  assert.deepEqual(answer.products, []);
  assert.equal(answer.bookingId, null);
  assert.equal(catalogueReads, beforeReads, "a pending household question must not retrieve or commit a cart");
});

test("direct and warm tone change prose without changing catalogue decisions or quantities", async () => {
  const direct = await answerFromCatalogue({ message: request, history: [], profile: profile({ tone: "direct" }) });
  const warm = await answerFromCatalogue({ message: request, history: [], profile: profile({ tone: "warm" }) });
  assert.ok(!direct.reply.startsWith("Let's make a lovely meal."));
  assert.ok(warm.reply.startsWith("Let's make a lovely meal. "));
  assert.deepEqual(planOf(direct), planOf(warm));
  assert.deepEqual(direct.constraints, warm.constraints);
});

test("usual pantry does not exclude current required rice or oil without customer confirmation", async () => {
  const answer = await answerFromCatalogue({ message: request, history: [], profile: profile({ pantry: ["rice", "oil"] }) });
  const plan = planOf(answer);
  const selected = plan.stores.flatMap(store => store.items.map(item => item.productId));
  assert.ok(selected.includes("context_8"), "oil remains in the current basket");
  assert.ok(selected.includes("context_10"), "rice remains in the current basket");
  assert.match(plan.notes.join(" "), /kept the ingredients.*until you confirm/);
});

test("revoked profile is identical to an answer without memory", async () => {
  const disabled = applyProfileOperation(profile({ household: 7, budget: 100, diet: "halal", tone: "warm", pantry: ["rice", "oil"] }), { op: "disable" }, now)!;
  const baseline = await answerFromCatalogue({ message: request, history: [] });
  const revoked = await answerFromCatalogue({ message: request, history: [], profile: disabled });
  assert.deepEqual(revoked, baseline);
});

test("model candidates cannot bypass saved budget or dietary constraints and receive no saved private fields", async () => {
  process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
  try {
    sent = [];
    modelReply = JSON.stringify({ reply: "Options to review", picks: [{ productId: "context_10", quantity: 1 }, { productId: "expensive_rice", quantity: 1 }], needsClarification: false });
    const budgeted = await answerFromCatalogue({ message: "find something tasty", history: [], profile: profile({ budget: 100, neighbourhood: "Sea Point", diet: "no_preference" }) });
    assert.ok(sent.length > 0);
    assert.ok(sent.every(text => !text.includes("expensive_rice") && !text.includes("Sea Point") && !text.includes("no_preference")));
    assert.ok(budgeted.products.every(product => product.priceCents <= 10000 && product.id !== "expensive_rice"));
    modelReply = JSON.stringify({ reply: "Unverified choice", picks: [{ productId: "context_0", quantity: 1 }], needsClarification: false });
    sent = [];
    const dietary = await answerFromCatalogue({ message: "find something tasty", history: [], profile: profile({ diet: "halal" }) });
    assert.deepEqual(dietary.products, []);
    assert.ok(sent.every(text => !text.includes("context_0")));
  } finally { process.env.NOWWW_ALLOW_EXTERNAL_AI = "false"; }
});

test("model quantities cannot exceed the saved aggregate basket budget", async () => {
  process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
  try {
    modelReply = JSON.stringify({ reply: "Two bags", picks: [{ productId: "context_10", quantity: 2 }], needsClarification: false });
    const answer = await answerFromCatalogue({ message: "find something tasty", history: [], profile: profile({ budget: 100 }) });
    assert.equal(answer.needsClarification, true);
    assert.deepEqual(answer.products, []);
    assert.ok(!("picks" in answer) || !answer.picks?.length);
    assert.match(answer.reply, /budget|spending|limit|doesn't fit/i);
  } finally { process.env.NOWWW_ALLOW_EXTERNAL_AI = "false"; }
});
