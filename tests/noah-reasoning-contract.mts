import assert from "node:assert/strict";
import test from "node:test";
process.env.NOWWW_ALLOW_EXTERNAL_AI = "true";
process.env.GOOGLE_CLOUD_PROJECT = "synthetic-reasoning-contract";
let response = { reply: "Here's an explanation.", knowledge: "Sauté aromatics gently before adding spices.", picks: [], services: [] } as Record<string, unknown>;
let sent = "";
Object.assign(globalThis, { vertexClient: { models: { generateContent: async ({ contents }: { contents: string }) => { sent = contents; return { text: JSON.stringify(response) }; } } } });
const { proposeFromCatalogue, noahContextForModel, safeNoahProposalText } = await import("../lib/ai/noah");
const item = { id: "real_sku", name: "Rice 1kg", priceCents: 2000, vendorId: "real_vendor", merchant: "Real merchant", category: "grocery", proposalOnly: false, priceConfirmed: true, servedHot: false };

test("general knowledge works without a catalogue and makes no live research call", async () => {
  const answer = await proposeFromCatalogue("Why toast whole spices?", [], []);
  assert.equal(answer?.knowledge, "Sauté aromatics gently before adding spices.");
  assert.deepEqual(answer?.products, []);
  assert.ok(sent.endsWith("Why toast whole spices?"));
});

test("provider output cannot assert completed bookings, payments, assignments or completed research", async () => {
  for (const claim of ["I've booked your ride.", "Your payment is confirmed.", "Your driver is assigned.", "I just checked the opening hours.", "FreshStop is open now.", "Your order has been placed.", "Ek het jou rit bespreek.", "Jou betaling is bevestig.", "Die winkel is nou oop.", "Ngikubhukhele itekisi.", "Inkokhelo yakho iqinisekisiwe.", "Umshayeli wakho usendleleni."]) {
    response = { reply: claim, knowledge: claim, picks: [{ productId: item.id, quantity: 1 }], services: [], needsClarification: false };
    const answer = await proposeFromCatalogue("show rice", [], [item]);
    assert.ok(answer);
    assert.doesNotMatch(answer.reply, /I've booked|is confirmed|is assigned|I just checked|is open now|has been placed/);
    assert.equal(answer.knowledge, undefined);
    assert.notEqual(answer.reply, claim);
    assert.deepEqual(answer.picks, [{ productId: item.id, quantity: 1 }]);
    assert.equal(answer.products[0], item);
  }
  assert.equal(safeNoahProposalText("I haven't booked a ride; review the quote first."), true);
});

test("model context forwards sourced facts and constrained task fields without account or approval data", () => {
  const task = { actorId: "private_account", approvals: ["private_quote"], results: ["private_result"], intent: "plan", language: "zu", constraints: { budget: { maximumCents: 60000 } }, servings: 6 };
  const context = noahContextForModel({ task, researchFacts: [
    { text: "A sourced public fact", sourceUrl: "https://example.org/source", retrievedAt: "2026-10-16T12:00:00Z", asOf: null, uncertainty: ["Public evidence only"] },
    { text: "Unattributed unchecked assertion", sourceUrl: null, retrievedAt: null, asOf: null, uncertainty: [] },
  ] });
  assert.match(context, /A sourced public fact/);
  assert.match(context, /"language":"zu"/);
  assert.doesNotMatch(context, /private_account|private_quote|private_result|Unattributed unchecked assertion/);
});

test("duplicate services collapse and unavailable registry bindings cannot become model handoffs", async () => {
  response = { reply: "Review your service options.", picks: [], services: [{ type: "RIDE", title: "Ride to Durban", destinationQuery: "Durban" }, { type: "RIDE", title: "Same ride", destinationQuery: "Durban" }, { type: "DELIVERY", title: "Send parcel" }] };
  const available = await proposeFromCatalogue("ride and parcel", [], [], undefined, { capabilities: [
    { id: "ride_quote", availability: "conditional", permission: "read", requiredInputs: ["pickup", "destination"], limits: ["Review required"] },
    { id: "parcel_quote", availability: "unavailable", permission: "read", requiredInputs: [], limits: [] },
  ] });
  assert.equal(available?.services.length, 1);
  assert.equal(available?.services[0].type, "RIDE");
  const unavailable = await proposeFromCatalogue("ride", [], [], undefined, { capabilities: [] });
  assert.deepEqual(unavailable?.services, []);
});

test("invented SKUs, unsafe quantities and repeated picks cannot produce money or duplicate products", async () => {
  response = { reply: "Review the real catalogue item.", picks: [{ productId: "imaginary", quantity: 1 }, { productId: item.id, quantity: 2 }, { productId: item.id, quantity: 20 }, { productId: item.id, quantity: -1 }], services: [] };
  const answer = await proposeFromCatalogue("rice under R50", [], [item]);
  assert.deepEqual(answer?.picks, [{ productId: item.id, quantity: 2 }]);
  assert.equal(answer?.products.length, 1);
  assert.equal(answer?.products[0].priceCents, 2000);
});

test("external prompt drops payment/contact/credential text while preserving real numeric SKU IDs", async () => {
  response = { reply: "Review the item.", picks: [], services: [] };
  await proposeFromCatalogue("Show rice; my card is 4111111111111111, cvv 123, email me@example.org", ["token private_token_value"], [{ ...item, id: "1234567890123456", name: "Rice 1kg contact 0712345678", merchant: "Vendor me@example.org" }]);
  assert.doesNotMatch(sent, /4111111111111111|cvv 123|private_token_value|me@example.org|0712345678/);
  assert.match(sent, /1234567890123456/, "real product IDs must remain available for server validation");
});

test("request cancellation aborts provider work and prevents starting an already cancelled call", async () => {
  const { boundedNoahCall } = await import("../lib/ai/noah");
  const controller = new AbortController();
  let providerSignal: AbortSignal | undefined;
  const running = boundedNoahCall(signal => { providerSignal = signal; return new Promise<never>(() => {}); }, 1000, controller.signal);
  controller.abort();
  await assert.rejects(running, { name: "AbortError" });
  assert.equal(providerSignal?.aborted, true);
  let calls = 0;
  await assert.rejects(boundedNoahCall(async () => { calls += 1; return "unreachable"; }, 1000, controller.signal), { name: "AbortError" });
  assert.equal(calls, 0);
});
