import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { checkoutProviders, ownedPaymentProvider, PaymentRoutingError, selectCheckoutProvider } from "../lib/payment-provider-routing";

// Controlled I/O only: no payment credential, network, or database service is used.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", PAYMENT_PROVIDER: "paystack", PAYSTACK_SECRET_KEY: "sk_test_isolated", STRIPE_SECRET_KEY: "sk_test_isolated" });
for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "VERCEL_ENV"]) delete process.env[key];
type Row = Record<string, unknown>;
let booking: Row;
let stripeCalls = 0;
let outboundCalls = 0;
const user = { id: "customer", email: "customer@example.invalid", name: "Customer", phone: "ci-customer", role: "USER" };
const fake = {
  user: { findUnique: async ({ where }: { where: Row }) => where.id === "customer" || where.id === "other" ? { ...user, id: where.id } : null },
  booking: { findUnique: async () => structuredClone(booking), updateMany: async () => ({ count: 1 }) },
  $queryRaw: async () => [{ count: 1, windowEnd: new Date(Date.now() + 60_000) }],
};
Object.assign(globalThis, { prisma: fake, stripe: { checkout: { sessions: { create: async () => { stripeCalls++; throw new Error("Stripe recovery selected"); } } } } });
globalThis.fetch = async () => { outboundCalls++; throw new Error("Unexpected outbound request"); };
const checkout = await import("../app/api/checkout/route");
const whatsapp = await import("../lib/messaging/whatsapp-payment");
const configured = { stripe: true, paystack: true, demo: false };
const request = (actor?: string, body?: object) => new Request("http://localhost/api/checkout?bookingId=booking", {
  method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
});
beforeEach(() => {
  Object.assign(process.env, { PAYMENT_PROVIDER: "paystack", STRIPE_SECRET_KEY: "sk_test_isolated", PAYSTACK_SECRET_KEY: "sk_test_isolated" });
  booking = { id: "booking", userId: "customer", status: "PENDING", paymentStatus: "PENDING", paymentProvider: "stripe", stripeSessionId: null, stripePaymentIntentId: null, paystackAttempt: null, currency: "zar", total: 100, totalCents: 10000, creditAppliedCents: 0, vendorId: null, vendor: null, user, aiAgentLog: null };
  stripeCalls = 0; outboundCalls = 0;
});
test("persisted Stripe claim survives cutover before a session ID was returned", () => {
  assert.equal(ownedPaymentProvider({ paymentProvider: "stripe" }), "stripe");
  assert.equal(selectCheckoutProvider({ paymentProvider: "stripe" }, "paystack", ["stripe"]), "stripe");
});
test("persisted Paystack claim and legacy references retain originating ownership", () => {
  assert.equal(ownedPaymentProvider({ paymentProvider: "paystack" }), "paystack");
  assert.equal(ownedPaymentProvider({ stripeSessionId: "cs_old" }), "stripe");
  assert.equal(ownedPaymentProvider({ stripeSessionId: "cs_old", stripePaymentIntentId: "pi_old" }), "stripe");
  assert.equal(ownedPaymentProvider({ paystackAttempt: { id: "attempt" } }), "paystack");
});
test("unknown or contradictory durable ownership fails closed", () => {
  for (const facts of [{ paymentProvider: "payfast" }, { paymentProvider: "" }, { paymentProvider: "paystack", stripeSessionId: "cs_old" }, { paymentProvider: "demo", stripePaymentIntentId: "pi_old" }, { paymentProvider: "stripe", stripePaymentIntentId: "pi_orphan" }, { paymentProvider: "stripe", paystackAttempt: { id: "attempt" } }, { stripeSessionId: "cs_old", paystackAttempt: { id: "attempt" } }]) assert.throws(() => ownedPaymentProvider(facts), PaymentRoutingError);
});
test("new checkout uses only explicitly available configured options", () => {
  assert.equal(selectCheckoutProvider({}, "auto", ["paystack"]), "paystack");
  assert.throws(() => selectCheckoutProvider({}, "stripe", ["paystack"]));
  assert.throws(() => selectCheckoutProvider({}, "auto", []));
});
test("missing legacy credentials never offers another available provider", () => {
  assert.deepEqual(checkoutProviders({ paymentProvider: "stripe" }, ["paystack"], { ...configured, stripe: false }), []);
  assert.deepEqual(checkoutProviders({ paymentProvider: "stripe" }, ["paystack"], configured), ["stripe"]);
});
test("global checkout options remain compatible and are never cached", async () => {
  const response = await checkout.GET(new Request("http://localhost/api/checkout"));
  const data = await response.json();
  assert.equal(data.provider, "paystack"); assert.ok(data.available.includes("paystack")); assert.equal(response.headers.get("cache-control"), "no-store");
});
test("booking options require identity and owner without exposing payment facts", async () => {
  assert.equal((await checkout.GET(request())).status, 401);
  const response = await checkout.GET(request("other"));
  assert.equal(response.status, 404); assert.deepEqual(await response.json(), { error: "Booking not found" }); assert.equal(outboundCalls, 0);
});
test("owned booking options show original configured provider after cutover", async () => {
  const response = await checkout.GET(request("customer"));
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { available: ["stripe"], provider: "stripe", providerLocked: true, scope: "booking", mode: "test", currency: "zar" });
});
test("unavailable original provider remains locked and never falls back", async () => {
  delete process.env.STRIPE_SECRET_KEY;
  const data = await (await checkout.GET(request("customer"))).json();
  assert.deepEqual(data.available, []); assert.equal(data.provider, "stripe"); assert.equal(data.providerLocked, true);
  assert.equal((await checkout.POST(request("customer", { bookingId: "booking", provider: "paystack" }))).status, 503);
  assert.equal(stripeCalls, 0); assert.equal(outboundCalls, 0);
});
test("contradictory owned facts return reconciliation conflict before provider calls", async () => {
  booking.stripeSessionId = "cs_old"; booking.paymentProvider = "paystack";
  assert.equal((await checkout.GET(request("customer"))).status, 409);
  assert.equal((await checkout.POST(request("customer", { bookingId: "booking" }))).status, 409);
  await assert.rejects(whatsapp.whatsappPaymentLink("customer", "booking"), { name: "PaymentRoutingError", message: /reconciliation/ });
  assert.equal(stripeCalls, 0); assert.equal(outboundCalls, 0);
});
test("closed and paid bookings expose no actionable retry option", async () => {
  for (const patch of [{ status: "CANCELLED" }, { status: "COMPLETED" }, { paymentStatus: "PAID" }, { paymentStatus: "REFUNDED" }]) {
    const previous = { ...booking }; Object.assign(booking, patch);
    assert.deepEqual((await (await checkout.GET(request("customer"))).json()).available, []);
    booking = previous;
  }
});
test("web and WhatsApp recover Stripe's no-ID claim through its original adapter", async () => {
  const response = await checkout.POST(request("customer", { bookingId: "booking", provider: "paystack" }));
  assert.equal(response.status, 502); assert.equal((await response.json()).error, "Stripe recovery selected");
  await assert.rejects(whatsapp.whatsappPaymentLink("customer", "booking"), /Stripe recovery selected/);
  assert.equal(stripeCalls, 2); assert.equal(outboundCalls, 0);
});
