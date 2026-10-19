import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
assertIntegrationDatabaseTarget();

// Real PostgreSQL; provider I/O is a controlled contract, not provider acceptance.
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", STRIPE_SECRET_KEY: "sk_test_isolated", PAYSTACK_SECRET_KEY: "sk_test_isolated", NEXT_PUBLIC_APP_URL: "https://example.invalid" });
for (const key of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "VERCEL_ENV"]) delete process.env[key];
const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const globals = globalThis as unknown as { prisma?: PrismaClient; stripe?: unknown };
const previous = { prisma: globals.prisma, stripe: globals.stripe, fetch: globalThis.fetch };
globals.prisma = database;
const customerId = randomUUID();
const ids: string[] = [];
const stripeKeys: string[] = [];
let failStripe = true;
let stripeSession: Record<string, unknown> | null = null;
const providerCalls: string[] = [];
let transactionStatus = "pending";
let paystackReference = "";
globals.stripe = { checkout: { sessions: {
  create: async (params: { metadata: Record<string, unknown>; line_items: Array<{ price_data: { unit_amount: number; currency: string } }> }, options: { idempotencyKey: string }) => {
    stripeKeys.push(options.idempotencyKey);
    if (failStripe) throw new Error("Controlled lost Stripe initialize response");
    stripeSession = { id: `cs_${ids[0]}`, url: "https://checkout.stripe.com/c/pay/controlled", status: "open", payment_status: "unpaid", amount_total: params.line_items[0].price_data.unit_amount, currency: params.line_items[0].price_data.currency, metadata: params.metadata, livemode: false };
    return stripeSession;
  },
  retrieve: async (id: string) => { assert.equal(id, stripeSession?.id); return stripeSession; },
} } };
globalThis.fetch = async input => {
  const url = new URL(String(input));
  assert.equal(url.origin, "https://api.paystack.co");
  assert.equal(url.pathname, `/transaction/verify/${paystackReference}`);
  providerCalls.push(url.pathname);
  return new Response(JSON.stringify({ status: true, data: { id: 123456, reference: paystackReference, status: transactionStatus, amount: 10000, currency: "ZAR", domain: "test", metadata: { bookingId: ids[1], userId: customerId } } }), { headers: { "content-type": "application/json" } });
};
const checkout = await import("../../app/api/checkout/route");
const whatsapp = await import("../../lib/messaging/whatsapp-payment");
const paystack = await import("../../lib/paystack-payments");
const req = (id: string, provider: string) => new Request("http://localhost/api/checkout", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": customerId }, body: JSON.stringify({ bookingId: id, provider }) });
before(async () => { await database.user.create({ data: { id: customerId, email: `${customerId}@example.invalid`, phone: `ci-${customerId}`, name: "Provider recovery fixture" } }); });
after(async () => {
  try {
    await database.paymentEvent.deleteMany({ where: { bookingId: { in: ids } } });
    await database.paystackAttempt.deleteMany({ where: { bookingId: { in: ids }, booking: { userId: customerId } } });
    await database.booking.deleteMany({ where: { id: { in: ids }, userId: customerId } });
    await database.rateLimitCounter.deleteMany({ where: { key: { contains: customerId } } });
    await database.user.delete({ where: { id: customerId } });
  } finally { globals.prisma = previous.prisma; globals.stripe = previous.stripe; globalThis.fetch = previous.fetch; await database.$disconnect(); }
});
async function fixture(provider: "stripe" | "paystack" | null) {
  const id = randomUUID(); ids.push(id);
  return database.booking.create({ data: { id, userId: customerId, type: "RIDE", total: 100, totalCents: 10000, currency: "zar", paymentStatus: provider ? "PENDING" : "UNPAID", paymentProvider: provider, dispatchReady: false, aiAgentLog: { source: "transport" } } });
}

test("lost Stripe initialization persists claim; cutover retry uses same provider and idempotency key", async () => {
  process.env.PAYMENT_PROVIDER = "stripe";
  const booking = await fixture(null);
  assert.equal((await checkout.POST(req(booking.id, "auto"))).status, 502);
  const claimed = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
  assert.equal(claimed.paymentProvider, "stripe"); assert.equal(claimed.stripeSessionId, null); assert.equal(claimed.paymentStatus, "PENDING");
  process.env.PAYMENT_PROVIDER = "paystack"; failStripe = false;
  const response = await checkout.POST(req(booking.id, "paystack"));
  assert.equal(response.status, 200); assert.equal((await response.json()).provider, "stripe");
  assert.equal(stripeKeys.length, 2); assert.equal(stripeKeys[0], stripeKeys[1]); assert.equal(providerCalls.length, 0);
  assert.equal(await database.paystackAttempt.count({ where: { bookingId: booking.id } }), 0);
  assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);
});
test("WhatsApp retry after cutover reuses the same Stripe session and does not create checkout", async () => {
  const link = await whatsapp.whatsappPaymentLink(customerId, ids[0]);
  assert.equal(link.paid, false); assert.equal("url" in link ? link.url : null, stripeSession?.url);
  assert.equal(stripeKeys.length, 2); assert.equal(providerCalls.length, 0);
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: ids[0] } })).paymentStatus, "PENDING");
});
test("legacy Paystack retry after Stripe cutover retains reference in web and WhatsApp", async () => {
  const booking = await fixture("paystack");
  paystackReference = paystack.paystackReference(booking.id, "test");
  await database.paystackAttempt.create({ data: { bookingId: booking.id, reference: paystackReference, amountCents: 10000, currency: "ZAR", mode: "test", status: "PENDING", checkoutUrl: "https://checkout.paystack.com/controlled", createdAt: new Date(Date.now() - 120000) } });
  process.env.PAYMENT_PROVIDER = "stripe";
  const response = await checkout.POST(req(booking.id, "stripe"));
  assert.equal(response.status, 200);
  const body = await response.json(); assert.equal(body.provider, "paystack"); assert.equal(body.reference, paystackReference); assert.equal(body.reused, true);
  const link = await whatsapp.whatsappPaymentLink(customerId, booking.id); assert.equal("url" in link ? link.url : null, body.url);
  assert.equal(providerCalls.length, 2); assert.equal(stripeKeys.length, 2);
  assert.equal(await database.paystackAttempt.count({ where: { bookingId: booking.id } }), 1);
});
test("late original-provider success after cutover settles once with balanced accounting", async () => {
  transactionStatus = "success";
  await paystack.confirmPaystackPayment(paystackReference);
  await paystack.confirmPaystackPayment(paystackReference);
  const booking = await database.booking.findUniqueOrThrow({ where: { id: ids[1] } });
  assert.equal(booking.paymentProvider, "paystack"); assert.equal(booking.paymentStatus, "PAID"); assert.equal(booking.status, "PENDING"); assert.equal(booking.dispatchReady, false);
  const ledger = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
  assert.equal(ledger.length, 2); assert.equal(ledger.reduce((sum, item) => sum + item.amountCents, 0), 0);
  assert.equal(await database.paymentEvent.count({ where: { bookingId: booking.id, provider: "paystack", status: "PROCESSED" } }), 1);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: booking.id, event: "PAYMENT_CONFIRMED" } }), 1);
  assert.equal(stripeKeys.length, 2);
});
