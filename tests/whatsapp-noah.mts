import { halalEvidence } from "./helpers/catalogue-evidence";
import assert from "node:assert/strict";
import test from "node:test";

/**
 * Noah's answer written out for WhatsApp.
 *
 * A chat has no Add buttons and no basket beside it, so the risks are about
 * what the words imply: that a list of products is a purchase, that a price is
 * firmer than it is, or that a store listed only as a preview will take an
 * order. Each test pins one of those down.
 */

const { noahForWhatsApp, safetyForWhatsApp, whatsappIntroduction, NOT_AN_ORDER } =
  await import("../lib/messaging/whatsapp-noah");
const { safetyResponse } = await import("../lib/safety");

const SITE = "https://nowww.example/";
const product = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Brown bread", priceCents: 2199, vendorId: "v1", merchant: "Corner Grocer",
  proposalOnly: false, priceConfirmed: true, servedHot: false, ...over,
});

test("products are listed with our price and store, and one link to review and pay", () => {
  const text = noahForWhatsApp({ reply: "I found bread.", products: [product(), product({ id: "p2", name: "Milk 1L", priceCents: 1850 })] }, SITE);
  assert.match(text, /^I found bread\./);
  assert.match(text, /• Brown bread — R\s?21[.,]99, Corner Grocer/);
  assert.match(text, /• Milk 1L — R\s?18[.,]50, Corner Grocer/);
  assert.match(text, /Review and pay: https:\/\/nowww\.example\/merchants\/v1/);
  assert.equal(text.includes("//merchants"), false, "a trailing slash on the site doubled up");
  assert.match(text, /Choose the items on the website; this chat does not preload a basket/);
});

test("every list says plainly that nothing has been ordered", () => {
  const text = noahForWhatsApp({ reply: "Here you go.", products: [product()] }, SITE);
  assert.ok(text.includes(NOT_AN_ORDER), "a product list could be read as a purchase");
});

test("a shelf price nobody at the store confirmed is marked, and hot food is flagged", () => {
  const text = noahForWhatsApp({ reply: "x", products: [product({ priceConfirmed: false, servedHot: true })] }, SITE);
  assert.match(text, /\(price not yet confirmed by the store; served hot\)/);
});

test("a store listed only as a preview is not offered as somewhere to order", () => {
  const text = noahForWhatsApp({ reply: "x", products: [product({ proposalOnly: true, merchant: "Kota Palace" })] }, SITE);
  assert.match(text, /Kota Palace is a pilot store and can't take orders yet\./);
  assert.doesNotMatch(text, /Review and pay/, "a preview store was offered as a checkout");
  assert.equal(text.includes(NOT_AN_ORDER), false);
});

test("products from several stores lead to Noah, because one basket holds one store", () => {
  const text = noahForWhatsApp({
    reply: "x",
    products: [product(), product({ id: "p9", vendorId: "v2", merchant: "Other Store" })],
  }, SITE);
  assert.match(text, /Choose and pay with Noah: https:\/\/nowww\.example\/agent/);
  assert.doesNotMatch(text, /\/merchants\//, "a single-store link was offered for two stores");
});

test("all web catalogue matches survive WhatsApp formatting for paged delivery", () => {
  const many = Array.from({ length: 9 }, (_, i) => product({ id: `p${i}`, name: `Item ${i}` }));
  const text = noahForWhatsApp({ reply: "x", products: many }, SITE);
  assert.equal(text.match(/^• /gm)?.length, 9);
  assert.ok(text.includes("Item 8"), "a web catalogue choice was lost");
});

test("the same product twice is listed once", () => {
  const text = noahForWhatsApp({ reply: "x", products: [product(), product()] }, SITE);
  assert.equal(text.match(/Brown bread/g)?.length, 1);
});

test("a ride carries the place names into the form, never the sentence", () => {
  const text = noahForWhatsApp({
    reply: "I can help with a ride.",
    actions: [{ type: "RIDE", title: "Ride to the airport", destinationQuery: "King Shaka International Airport, Durban" }],
  }, SITE);
  assert.match(text, /Ride to the airport: https:\/\/nowww\.example\/ride\?destination=King\+Shaka\+International\+Airport%2C\+Durban/);
});

test("an answer with nothing to list is just Noah's words", () => {
  const text = noahForWhatsApp({ reply: "I couldn’t find a matching product.", products: [], actions: [] }, SITE);
  assert.equal(text, "I couldn’t find a matching product.");
});

test("the introduction says what Noah cannot do here", () => {
  const text = whatsappIntroduction(SITE);
  assert.match(text, /secure payment link/);
  assert.match(text, /can't search the web/);
  assert.match(text, /danger/);
  assert.match(text, /https:\/\/nowww\.example$/);
});

test("the safety answer gives every number, and never mentions a button a chat does not have", () => {
  for (const level of ["emergency", "unsafe"] as const) {
    const answer = safetyResponse(level);
    const text = safetyForWhatsApp(answer);
    assert.ok(text.startsWith(answer.reply), level);
    for (const action of answer.actions) {
      if (action.kind === "call") assert.ok(text.includes(action.number), `${level}: ${action.number} is missing`);
    }
    assert.doesNotMatch(text, /button/i, `${level}: told to press a button that is not there`);
    assert.match(text, /cannot send police, an ambulance or security/, `${level}: could be read as help being sent`);
    assert.match(text, /live location in WhatsApp/, `${level}: the share-location step was dropped`);
  }
});

test("general knowledge arrives first and labelled, then what NOWWW has for it", () => {
  const text = noahForWhatsApp({
    reply: "NOWWW has brown bread listed.",
    knowledge: "Bobotie: brown mince with curry powder, add soaked bread, top with egg, bake.",
    knowledgeNote: "From Noah’s general knowledge — not a NOWWW listing, and not checked on the web.",
    products: [product()],
  }, SITE);
  assert.ok(text.startsWith("From Noah’s general knowledge"), "the knowledge was not labelled, or not first");
  assert.ok(text.indexOf("Bobotie") < text.indexOf("NOWWW has brown bread"), "what NOWWW has came before the recipe it answers");
  assert.ok(text.indexOf("NOWWW has brown bread") < text.indexOf("• Brown bread"));
  assert.match(text, /Bobotie: brown mince/);
});

test("a meal plan on WhatsApp lists each store with its own subtotal and link, and names what isn't listed", async () => {
  const { buildMealPlan, readMealRequest } = await import("../lib/meal-plans");
  const plan = buildMealPlan(readMealRequest("braai for 10 halal")!, [
    { id: "b", name: "Halaal beef boerewors 1kg", priceCents: 13999, vendorId: "butcher", merchant: "Test Butchery", category: "GROCERY", proposalOnly: false, priceConfirmed: true, dietaryEvidence: halalEvidence },
    { id: "r", name: "Bread rolls 6 pack", priceCents: 2499, vendorId: "grocer", merchant: "Test Grocer", category: "GROCERY", proposalOnly: false, priceConfirmed: true, dietaryEvidence: halalEvidence },
  ]);
  const text = noahForWhatsApp({ reply: "A braai for 10, halaal.", plan }, SITE);
  assert.match(text, /Store 1 of 2: Test (Butchery|Grocer)/);
  assert.match(text, /• 2 × Halaal beef boerewors 1kg — R\s?279[.,]98 \(named halaal by the store\)/);
  assert.match(text, /• 3 × Bread rolls 6 pack/);
  assert.match(text, /Review and pay: https:\/\/nowww\.example\/merchants\/butcher/);
  assert.match(text, /Not on NOWWW near you yet: .*lamb chops/);
  assert.match(text, /current product-specific halaal evidence has been reviewed/);
  assert.ok(text.includes(NOT_AN_ORDER));
});

test("a pilot proposal in a meal plan is explained once, not twice", async () => {
  const { buildMealPlan, readMealRequest } = await import("../lib/meal-plans");
  const plan = buildMealPlan(readMealRequest("bobotie for 6")!, [
    { id: "m", name: "Beef Mince 1kg", priceCents: 11999, vendorId: "fl", merchant: "Proposal Market", category: "GROCERY", proposalOnly: true, priceConfirmed: false },
  ]);
  const text = noahForWhatsApp({ reply: "Bobotie for 6.", plan }, SITE);
  assert.equal(text.split("Proposal Market is a pilot store").length - 1, 1, text);
  assert.doesNotMatch(text, /Review and pay/, "a pilot store was offered as a checkout");
});



test("unconfirmed catalogue prices lead to review, never a ready-to-pay claim", () => {
  const text = noahForWhatsApp({ reply: "I found a listing.", products: [
    product({ priceConfirmed: false }),
  ] }, SITE);
  assert.match(text, /Review listings and confirm prices: https:\/\/nowww\.example\/merchants\/v1/);
  assert.doesNotMatch(text, /Review and pay:/);
  assert.ok(text.includes(NOT_AN_ORDER));
});

test("unconfirmed meal-plan prices are explicitly indicative, not checkout-ready", () => {
  const plan = {
    kind: "list" as const, title: "Shopping list", people: 1,
    stores: [{ vendorId: "v1", merchant: "Corner Grocer", proposalOnly: false,
      items: [{ productId: "p1", name: "Brown bread", category: "GROCERY", quantity: 1,
        unitCents: 2199, for: "bread", need: "one loaf", sized: true, indicative: true }],
      subtotalCents: 2199 }],
    missing: [], notes: [], recipes: [], method: null,
  };
  const text = noahForWhatsApp({ reply: "A possible shopping list.", plan }, SITE);
  assert.match(text, /Some prices are unconfirmed; confirm the current total/);
  assert.match(text, /Review listings: https:\/\/nowww\.example\/merchants\/v1/);
  assert.doesNotMatch(text, /Review and pay:/);
  assert.ok(text.includes(NOT_AN_ORDER));
});

test("a signed review link only gives the not-an-order notice once", () => {
  const plan = {
    kind: "list" as const, title: "Shopping list", people: 1,
    stores: [{ vendorId: "v1", merchant: "Corner Grocer", proposalOnly: false,
      items: [{ productId: "p1", name: "Brown bread", category: "GROCERY", quantity: 1,
        unitCents: 2199, for: "bread", need: "one loaf", sized: true }],
      subtotalCents: 2199 }],
    missing: [], notes: [], recipes: [], method: null,
  };
  const text = noahForWhatsApp({ reply: "Review this basket.", plan }, SITE, "https://nowww.example/agent/review?proposal=test");
  assert.equal(text.split(NOT_AN_ORDER).length - 1, 1, "Do not repeat payment warnings in one WhatsApp response");
  assert.doesNotMatch(text, /Review and pay:/);
});

test("the first WhatsApp greeting stays concise and distinguishes SOS from emergency dispatch", () => {
  const text = whatsappIntroduction(SITE, { controlRoom: true });
  assert.ok(text.length < 540, "A greeting should fit into one easy-to-read WhatsApp message");
  assert.match(text, /not emergency dispatch/);
  assert.match(text, /without your confirmation/);
});
