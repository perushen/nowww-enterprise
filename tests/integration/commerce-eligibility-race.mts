import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { assertIntegrationDatabaseTarget } from "../helpers/database-target";

const target = assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", NOWWW_PILOT_MERCHANT_SCOPE: "all", PAYMENT_PROVIDER: "stripe", STRIPE_SECRET_KEY: "sk_test_synthetic_eligibility_no_provider_io", NOAH_QUOTE_SECRET: "synthetic-eligibility-race-quote-secret" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.toString() }) });
const globals = globalThis as unknown as { prisma?: PrismaClient };
const previous = globals.prisma;
const tag = randomUUID();
const userIds = [`qa-eligibility-customer-${tag}`, `qa-eligibility-vendor-${tag}`];
let vendorId: string, productId: string;
let changeAtCommit: "service" | "category" | null = null;
const bookingIds: string[] = [];
globals.prisma = new Proxy(db, { get(target, key) {
  if (key === "$transaction") return async <T,>(work: (tx: Prisma.TransactionClient) => Promise<T>) => {
    // The quote/preflight queries already returned. Another committed request
    // now removes this merchant's service before the checkout tx starts.
    const change = changeAtCommit; changeAtCommit = null;
    if (change === "service") await db.vendor.update({ where: { id: vendorId }, data: { services: [] } });
    if (change === "category") await db.product.update({ where: { id: productId }, data: { category: "beauty" } });
    return target.$transaction(work);
  };
  const value = Reflect.get(target, key);
  return typeof value === "function" ? value.bind(target) : value;
} });
const { prepareQuote, confirmQuote } = await import("../../lib/agent-commerce");

before(async () => {
  await db.user.createMany({ data: userIds.map((id, index) => ({ id, email: `${id}@example.invalid`, phone: `synthetic-${id}`, name: "Synthetic eligibility actor", role: index ? "VENDOR" : "USER" })) });
  vendorId = (await db.vendor.create({ data: { userId: userIds[1], businessName: "Synthetic eligibility store", services: ["GROCERY"], approvalStatus: "APPROVED" } })).id;
  productId = (await db.product.create({ data: { vendorId, name: "Synthetic eligibility SKU", price: 20, category: "grocery", available: true, priceConfirmed: true, stockRemaining: 3 } })).id;
});
after(async () => {
  changeAtCommit = null;
  try {
    await db.booking.deleteMany({ where: { id: { in: bookingIds }, userId: userIds[0] } });
    await db.product.deleteMany({ where: { id: productId, vendorId } });
    await db.vendor.deleteMany({ where: { id: vendorId, userId: userIds[1] } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  } finally { globals.prisma = previous; await db.$disconnect(); }
});

for (const stockRemaining of [3, null]) test(`checkout rechecks merchant service eligibility inside commit with ${stockRemaining === null ? "merchant-managed" : "finite"} stock`, async () => {
  await db.vendor.update({ where: { id: vendorId }, data: { services: ["GROCERY"] } });
  await db.product.update({ where: { id: productId }, data: { stockRemaining } });
  const quote = await prepareQuote(userIds[0], [{ productId, quantity: 1 }]);
  const bookingId = `noah_${quote.id}`; bookingIds.push(bookingId);
  changeAtCommit = "service";
  await assert.rejects(confirmQuote(quote), /merchant no longer supports this product service/i, "A service revoked after preflight must not create a payable order");
  assert.equal(await db.booking.count({ where: { id: bookingId } }), 0);
  assert.equal(await db.orderLine.count({ where: { bookingId } }), 0);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId } }), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, stockRemaining);
});

test("checkout rejects a SKU moved into a different service category after signed-quote preflight", async () => {
  await db.vendor.update({ where: { id: vendorId }, data: { services: ["GROCERY", "BEAUTY"] } });
  await db.product.update({ where: { id: productId }, data: { stockRemaining: 3, category: "grocery" } });
  const quote = await prepareQuote(userIds[0], [{ productId, quantity: 1 }]);
  assert.equal(quote.type, "GROCERY");
  const bookingId = `noah_${quote.id}`; bookingIds.push(bookingId);
  changeAtCommit = "category";
  await assert.rejects(confirmQuote(quote), /merchant no longer supports this product service/i, "Current service eligibility cannot silently replace the customer's signed category");
  assert.equal(await db.booking.count({ where: { id: bookingId } }), 0);
  assert.equal(await db.orderLine.count({ where: { bookingId } }), 0);
  assert.equal(await db.inventoryReservation.count({ where: { bookingId } }), 0);
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stockRemaining, 3);
});
