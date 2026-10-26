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
let paystackBookingId = "";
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
  return new Response(JSON.stringify({ status: true, data: { id: 123456, reference: paystackReference, status: transactionStatus, amount: 10000, currency: "ZAR", domain: "test", metadata: { bookingId: paystackBookingId, userId: customerId } } }), { headers: { "content-type": "application/json" } });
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

test("existing Stripe claim is locked and cannot restart with x402", async () => {
  const booking = await fixture("stripe");
  assert.equal((await checkout.POST(req(booking.id, "x402"))).status, 409);
  const data = await (await checkout.GET(new Request("http://localhost/api/checkout?bookingId=" + booking.id, { headers: { "x-nowww-user-id": customerId } }))).json();
  assert.equal(data.provider, "stripe");
  assert.equal(data.providerLocked, true);
  assert.deepEqual(data.available, []);
  await assert.rejects(whatsapp.whatsappPaymentLink(customerId, booking.id), /historical payment/i);
  assert.equal(stripeKeys.length, 0);
  assert.equal(providerCalls.length, 0);
  assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);
});
test("historical Paystack attempt cannot re-open or switch to x402", async () => {
  const booking = await fixture("paystack");
  paystackReference = paystack.paystackReference(booking.id, "test");
  paystackBookingId = booking.id;
  await database.paystackAttempt.create({ data: { bookingId: booking.id, reference: paystackReference, amountCents: 10000, currency: "ZAR", mode: "test", status: "PENDING", checkoutUrl: "https://checkout.paystack.com/controlled", createdAt: new Date(Date.now() - 120000) } });
  assert.equal((await checkout.POST(req(booking.id, "paystack"))).status, 400);
  assert.equal((await checkout.POST(req(booking.id, "auto"))).status, 409);
  await assert.rejects(whatsapp.whatsappPaymentLink(customerId, booking.id), /historical payment/i);
  const data = await (await checkout.GET(new Request("http://localhost/api/checkout?bookingId=" + booking.id, { headers: { "x-nowww-user-id": customerId } }))).json();
  assert.equal(data.provider, "paystack");
  assert.deepEqual(data.available, []);
  assert.equal(providerCalls.length, 0);
  assert.equal(await database.paystackAttempt.count({ where: { bookingId: booking.id } }), 1);
});
test("late original Paystack provider success still settles exactly once", async () => {
  transactionStatus = "success";
  await paystack.confirmPaystackPayment(paystackReference);
  await paystack.confirmPaystackPayment(paystackReference);
  const booking = await database.booking.findUniqueOrThrow({ where: { id: paystackBookingId } });
  assert.equal(booking.paymentProvider, "paystack");
  assert.equal(booking.paymentStatus, "PAID");
  assert.equal(booking.status, "PENDING");
  assert.equal(booking.dispatchReady, false);
  const ledger = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
  assert.equal(ledger.length, 2);
  assert.equal(ledger.reduce((sum, item) => sum + item.amountCents, 0), 0);
  assert.equal(await database.paymentEvent.count({ where: { bookingId: booking.id, provider: "paystack", status: "PROCESSED" } }), 1);
  assert.equal(await database.bookingEvent.count({ where: { bookingId: booking.id, event: "PAYMENT_CONFIRMED" } }), 1);
  assert.equal(stripeKeys.length, 0);
});
