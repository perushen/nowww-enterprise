import { openServiceIntakeFixture } from "./helpers/service-intake-fixture";
import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", NOAH_QUOTE_SECRET: "isolated-whatsapp-checkout-test-secret", STRIPE_SECRET_KEY: "sk_test_isolated" });
import type { WhatsAppCheckout } from "../lib/messaging/whatsapp-commerce";
import type { InboundMessage } from "../lib/messaging/whatsapp-inbound";
type Thread = { phone: string; userId: string | null; linkedAt: Date | null; flowAt: Date; flow: { kind: string; reviews: Array<{ hash: string; expiresAt: number; items: Array<{ productId: string; quantity: number }> }>; checkout?: WhatsAppCheckout } };
let thread: Thread;
let price = 20;
let paymentCalls = 0;
let failPayment = false;
let configured = true;
let reconcileCalls = 0;
let reconcileFails = false;
let reconcilePays = false;
const bookings = new Map<string, { id: string; userId: string; status: string; paymentStatus: string; vendorId?: string } & Record<string, unknown>>();
const lines = new Map<string, { id: string }>();
let lastDestination: unknown;
const product = () => ({ id: "bread", name: "Bread", price, priceConfirmed: true, available: true, stockRemaining: null, variantLabel: null, category: "grocery", vendorId: "market", vendor: { id: "market", businessName: "Verified Market", approvalStatus: "APPROVED", services: ["GROCERY"], proposalOnly: false } });
const db = {
  serviceIntakeControl: openServiceIntakeFixture,
  whatsAppThread: { findUnique: async () => thread },
  product: { findMany: async () => [product()] },
  vendor: { findUnique: async () => ({ ...product().vendor, userId: "merchant-owner", acceptingOrders: true, operatingPolicy: null, operatingRevision: 0 }) },
  $queryRaw: async (sql: TemplateStringsArray, scope?: unknown) => sql.join("").includes('"ServiceIntakeControl"') ? [{ scope }] : [{ id: "merchant-owner" }],
  booking: {
    count: async () => 0,
    findUnique: async ({ where }: { where: { id: string } }) => bookings.get(where.id) ?? null,
    upsert: async ({ where, create }: { where: { id: string }; create: { id: string; userId: string } & Record<string, unknown> }) => { if (!bookings.has(where.id)) bookings.set(where.id, { ...create, paymentStatus: "UNPAID", status: "PENDING" }); return bookings.get(where.id); },
  },
  orderLine: { createMany: async ({ data }: { data: Array<{ id: string }> }) => { for (const line of data) lines.set(line.id, line); return { count: data.length }; } },
  bookingEvent: { create: async () => null, upsert: async ({create}: {create:Record<string,unknown>}) => create },
  $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(db),
};
Object.assign(globalThis, { prisma: db });
const { whatsappCommerceTurn } = await import("../lib/messaging/whatsapp-commerce");
const { prepareQuote } = await import("../lib/agent-commerce");
function reset() {
  bookings.clear(); lines.clear(); price = 20; paymentCalls = 0; failPayment = false; configured = true; reconcileCalls = 0; reconcileFails = false; reconcilePays = false; lastDestination = undefined;
  thread = { phone: "27820000000", userId: "customer", linkedAt: new Date(), flowAt: new Date(), flow: { kind: "noah", reviews: [{ hash: "review", expiresAt: Date.now() + 1800000, items: [{ productId: "bread", quantity: 0 }] }] } };
}
const deps = {
  save: async (_phone: string, flow: object) => { thread.flow = JSON.parse(JSON.stringify(flow)); },
  reconcileX402: async (id: string, userId: string, provider: string) => {
    assert.equal(userId, "customer");
    assert.ok(["x402", "x402-mainnet"].includes(provider));
    reconcileCalls++;
    if (reconcileFails) throw new Error("private RPC outage");
    if (reconcilePays) {
      const booking = bookings.get(id);
      if (booking) booking.paymentStatus = "PAID";
    }
  },
  configured: () => configured,
  receipt: async () => {}, activate: async () => false,
  payment: async (_userId: string, bookingId: string) => { paymentCalls++; assert.ok(bookings.has(bookingId)); if (failPayment) throw new Error("secret database failure"); return { paid: false as const, url: `https://nowww.co.za/checkout/x402?bookingId=${encodeURIComponent(bookingId)}`, testMode: true }; },
  quote: async (userId: string, items: unknown, destination?: { address: string; lat: number; lng: number }) => { lastDestination = destination; return prepareQuote(userId, items); },
  nameOfPlace: async () => "1 Test Street, Durban, South Africa",
  findPlace: async () => ({ address: "1 Test Street, Durban, South Africa", lat: -29.8, lng: 31.0 }),
};
async function turn(text: string, location?: InboundMessage["location"]) {
  const response = await whatsappCommerceTurn({ thread, site: "https://nowww.co.za", message: { from: thread.phone, messageId: Math.random().toString(), timestamp: Date.now() / 1000, text, fromButton: false, location } }, deps);
  return { ...response, text: "text" in response ? response.text : undefined };
}

test("a matched phone without a signed-account link cannot quote or order", async () => {
  reset(); thread.linkedAt = null;
  const response = await turn("CHECKOUT");
  assert.match(response.text!, /nowww.co.za\/whatsapp/); assert.equal(bookings.size, 0); assert.equal(paymentCalls, 0);
});
test("search results start empty; editing quantities is explicit and bounded", async () => {
  reset(); assert.match((await turn("CHECKOUT")).text!, /empty/);
  await turn("SET 1 TO 21"); assert.equal(thread.flow.checkout, undefined);
  assert.match((await turn("ADD 1")).text!, /qty 1/);
  assert.match((await turn("SET 1 TO 3")).text!, /qty 3/);
  assert.match((await turn("REMOVE 1")).text!, /qty 0/); assert.equal(bookings.size, 0);
});
test("collection quotes actual catalogue prices; only fresh explicit confirmation writes an order", async () => {
  reset(); await turn("SET 1 TO 2"); await turn("CHECKOUT");
  assert.equal(bookings.size, 0);
  const quote = await turn("COLLECTION"); assert.match(quote.text!, /Total: R\s*40/); assert.match(quote.text!, /CONFIRM ORDER/);
  assert.equal(bookings.size, 0);
  const pay = await turn("CONFIRM ORDER"); assert.match(pay.text!, /TEST CHECKOUT/); assert.equal(bookings.size, 1); assert.equal(lines.size, 1);
  await turn("CONFIRM ORDER"); await turn("PAY"); assert.equal(bookings.size, 1); assert.equal(lines.size, 1);
});
test("a changed price, expired quote or rebound account cannot cross confirmation", async () => {
  for (const change of ["price", "expired", "account"]) {
    reset(); await turn("ADD 1"); await turn("COLLECTION");
    if (change === "price") price = 30;
    if (change === "expired") {
      const { verifyQuote, signQuote } = await import("../lib/agent-commerce");
      const quote = verifyQuote(thread.flow.checkout!.quoteToken, "customer");
      thread.flow.checkout!.quoteToken = signQuote({ ...quote, expiresAt: 0 });
    }
    if (change === "account") thread.userId = "someone-else";
    const result = await turn("CONFIRM ORDER"); assert.equal(bookings.size, 0); assert.equal(paymentCalls, 0); assert.doesNotMatch(result.text!, /secret/);
  }
});
test("provider unavailable creates no order; provider failure keeps one order for PAY retry", async () => {
  reset(); await turn("ADD 1"); await turn("COLLECTION"); configured = false;
  await turn("CONFIRM ORDER"); assert.equal(bookings.size, 0);
  configured = true; failPayment = true;
  assert.match((await turn("CONFIRM ORDER")).text!, /confirmed order is saved/); assert.equal(bookings.size, 1);
  failPayment = false; await turn("PAY"); assert.equal(bookings.size, 1); assert.equal(paymentCalls, 2);
});
test("a delivery pin is shown and confirmed before being used; arbitrary yes creates no order", async () => {
  reset(); const nothing = await turn("YES"); assert.equal(nothing.handled, false);
  await turn("ADD 1"); await turn("DELIVERY");
  const address = await turn("", { lat: -29.8, lng: 31.0, name: null, address: null });
  assert.match(address.text!, /CONFIRM ADDRESS/); assert.equal(lastDestination, undefined); assert.equal(bookings.size, 0);
  await turn("CONFIRM ADDRESS"); assert.deepEqual(lastDestination, { lat: -29.8, lng: 31, address: "1 Test Street, Durban, South Africa" }); assert.equal(bookings.size, 0);
});
test("customer saying PAID is never payment proof; verified database payment unlocks confirmation", async () => {
  reset(); await turn("ADD 1"); await turn("COLLECTION"); await turn("CONFIRM ORDER");
  assert.match((await turn("PAID")).text!, /not been confirmed/); assert.equal([...bookings.values()][0].paymentStatus, "UNPAID");
  [...bookings.values()][0].paymentStatus = "PAID";
  assert.match((await turn("PAYMENT STATUS")).text!, /confirmed by the provider/); assert.equal(thread.flow.checkout, undefined);
});
test("WhatsApp PAYMENT STATUS independently reconciles the original x402 transfer before reporting paid", async () => {
  reset(); await turn("ADD 1"); await turn("COLLECTION"); await turn("CONFIRM ORDER");
  const booking = [...bookings.values()][0];
  booking.paymentProvider = "x402-mainnet";
  booking.paymentStatus = "PENDING";
  reconcilePays = true;
  const result = await turn("PAYMENT STATUS");
  assert.match(result.text!, /Payment confirmed/);
  assert.equal(reconcileCalls, 1);
  assert.equal(paymentCalls, 1);
  assert.equal(bookings.size, 1);
});

test("WhatsApp uncertain x402 receipt neither claims paid nor starts another authorization", async () => {
  reset(); await turn("ADD 1"); await turn("COLLECTION"); await turn("CONFIRM ORDER");
  const booking = [...bookings.values()][0];
  booking.paymentProvider = "x402-mainnet";
  booking.paymentStatus = "PENDING";
  reconcileFails = true;
  const result = await turn("PAYMENT STATUS");
  assert.match(result.text!, /cannot be independently verified/i);
  assert.match(result.text!, /Do not sign a second transfer/i);
  assert.doesNotMatch(result.text!, /private RPC outage/);
  assert.equal(booking.paymentStatus, "PENDING");
  assert.equal(reconcileCalls, 1);
  assert.equal(paymentCalls, 1);
});

test("preview and unconfirmed-price merchants never get a confirmed order", async () => {
  reset(); await turn("ADD 1");
  for (const flag of ["proposalOnly", "indicativePricing"]) {
    const response = await whatsappCommerceTurn({ thread, site: "https://nowww.co.za", message: { from: thread.phone, messageId: flag, text: "COLLECTION", fromButton: false, timestamp: Date.now() / 1000 } }, { ...deps, quote: async (userId, items) => ({ ...await prepareQuote(userId, items), [flag]: true }) });
    assert.ok(response.handled); assert.match(response.text, /not confirmed/); assert.equal(bookings.size, 0); assert.equal(paymentCalls, 0);
  }
});
test("multi-merchant plans require a merchant choice and exclude other merchants from that quote", async () => {
  reset(); thread.flow.reviews[0].items = [{ productId: "bread", quantity: 2 }, { productId: "soap", quantity: 1 }];
  const selection = async () => [{ id: "bread", name: "Bread", priceCents: 2000, priceConfirmed: true, servedHot: false, category: "grocery", vendorId: "market", merchant: "Verified Market", proposalOnly: false }, { id: "soap", name: "Soap", priceCents: 1000, priceConfirmed: true, servedHot: false, category: "beauty", vendorId: "other", merchant: "Other Market", proposalOnly: false }];
  const request = async (text: string) => whatsappCommerceTurn({ thread, site: "https://nowww.co.za", message: { from: thread.phone, text, messageId: text, timestamp: Date.now() / 1000, fromButton: false } }, { ...deps, selection });
  const choice = await request("CHECKOUT"); assert.ok(choice.handled); assert.match(choice.text, /MERCHANT 1/); assert.equal(bookings.size, 0);
  await request("MERCHANT 1"); assert.deepEqual(thread.flow.checkout!.items, [{ productId: "bread", quantity: 2 }]);
  // Merchant filtering must not make a still-listed product impossible to add back.
  await request("ADD 2"); assert.deepEqual(thread.flow.checkout!.items, [{ productId: "bread", quantity: 2 }, { productId: "soap", quantity: 1 }]);
  await request("REMOVE 2");
  await request("COLLECTION"); await request("CONFIRM ORDER"); assert.equal(bookings.size, 1); assert.equal([...bookings.values()][0].vendorId, "market");
});
