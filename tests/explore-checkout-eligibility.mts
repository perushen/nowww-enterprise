import { openServiceIntakeFixture } from "./helpers/service-intake-fixture";
import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test" });
// This suite has no database or provider connection. Its rows simulate a shelf
// larger than discovery's cap, while applying Prisma's query filters.
type Product = {
  id: string; name: string; price: number; category: string; available: boolean;
  vendorId: string; servedHot: boolean; priceConfirmed: boolean;
  vendor: { id: string; businessName: string; services: string[]; approvalStatus: string; proposalOnly: boolean };
};
type Query = {
  where: { available: boolean; vendor: { approvalStatus: string }; id?: { in: string[] } };
  take: number;
};
const row = (id: string): Product => ({
  id, name: id, price: 25, category: "Grocery", available: true,
  vendorId: "market", servedHot: false, priceConfirmed: true,
  vendor: { id: "market", businessName: "Neighbourhood Market", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false },
});
let rows: Product[] = [];
const queries: Query[] = [];
Object.assign(globalThis, { prisma: {
    serviceIntakeControl: openServiceIntakeFixture,
  vendor: { findUnique: async ({ where }: { where: { id: string } }) => { const vendor = rows.find(p => p.vendorId === where.id)?.vendor; return vendor ? { ...vendor, acceptingOrders: true, operatingPolicy: null, operatingRevision: 0 } : null; } },
  booking: { count: async () => 0 },
  product: {
  findMany: async (query: Query) => {
    queries.push(query);
    return rows.filter((p) => p.available === query.where.available
      && p.vendor.approvalStatus === query.where.vendor.approvalStatus
      && (!query.where.id || query.where.id.in.includes(p.id)))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, query.take);
  },
} } });
const commerce = await import("../lib/agent-commerce");

test("discovery holds a full supermarket range", () => {
  // One proposal supermarket alone lists over 200 products; the pilot town has
  // five more stores. A cap that bites deletes the end of the alphabet.
  assert.ok(commerce.DISCOVERY_LIMIT >= 2000);
});

test("an eligible product beyond the discovery cap can be quoted at its server price", async () => {
  const cap = commerce.DISCOVERY_LIMIT;
  const last = "product-" + String(cap).padStart(5, "0");
  rows = Array.from({ length: cap + 1 }, (_, i) => row("product-" + String(i).padStart(5, "0")));
  const discovery = await commerce.commerceCatalogue();
  assert.equal(discovery.length, cap);
  assert.equal(discovery.some((p) => p.id === last), false);
  const quote = await commerce.prepareQuote("buyer", [{ productId: last, quantity: 2, price: 0.01 }]);
  assert.equal(quote.totalCents, 5000);
  assert.equal(quote.items[0].name, last);
  assert.deepEqual(queries.at(-1)?.where.id?.in, [last]);
  assert.equal(queries.at(-1)?.take, 1);
});

test("direct basket lookup retains all existing commerce eligibility gates", async () => {
  for (const mutate of [
    (p: Product) => { p.available = false; },
    (p: Product) => { p.vendor.approvalStatus = "SUSPENDED"; },
    (p: Product) => { p.vendor.services = []; },
    (p: Product) => { p.category = "Automotive"; },
    (p: Product) => { p.vendor.businessName = "Smoke fixture"; },
    (p: Product) => { p.price = Number.NaN; },
  ]) {
    const product = row("restricted");
    mutate(product);
    rows = [product];
    await assert.rejects(commerce.prepareQuote("buyer", [{ productId: product.id, quantity: 1 }]), /no longer available/);
  }
  rows = [];
  await assert.rejects(commerce.prepareQuote("buyer", [{ productId: "missing", quantity: 1 }]), /no longer available/);
});

test("basket validation bounds the lookup and still rejects mixed merchants", async () => {
  const before = queries.length;
  await assert.rejects(commerce.prepareQuote("buyer", Array.from({ length: 21 }, (_, i) => ({ productId: String(i), quantity: 1 }))), /1–20/);
  assert.equal(queries.length, before);
  rows = [row("first"), { ...row("second"), vendorId: "another-market" }];
  await assert.rejects(commerce.prepareQuote("buyer", rows.map((p) => ({ productId: p.id, quantity: 1 }))), /one merchant/);
});

test("proposal and unconfirmed-price indicators survive exact basket lookup", async () => {
  const product = row("proposal-product");
  product.vendor.proposalOnly = true;
  product.priceConfirmed = false;
  rows = [product];
  const quote = await commerce.prepareQuote("buyer", [{ productId: product.id, quantity: 1 }]);
  assert.equal(quote.proposalOnly, true);
  assert.equal(quote.indicativePricing, true);
});
