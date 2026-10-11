import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname), "Only a local disposable database is allowed");
assert.equal(database.pathname, "/nowww_ci", "Integration database must be named nowww_ci");
Object.assign(process.env, { NOAH_QUOTE_SECRET: "isolated-ci-quote-secret-long-enough-for-hmac", STRIPE_SECRET_KEY: "sk_test_ci" });
const { prisma } = await import("../../lib/prisma");
const { readCart, writeCart, assertCartQuote } = await import("../../lib/commerce-cart");
const { prepareQuote, confirmQuote, commerceSelection } = await import("../../lib/agent-commerce");
const { expireInventoryHolds, INVENTORY_HOLD_MS } = await import("../../lib/inventory");
const { reviewedHalalEvidence } = await import("../helpers/catalogue-evidence");
after(() => prisma.$disconnect());

async function fixture(run: (f: { users: string[]; vendor: string; product: string }) => Promise<void>, stock: number | null = 1) {
  const prefix = randomUUID();
  const users = Array.from({ length: 3 }, (_, i) => prefix + "-" + i);
  let vendor = "";
  try {
    await prisma.user.createMany({ data: users.map(id => ({ id, email: id + "@example.invalid", phone: id, name: "Isolated CI customer" })) });
    const merchant = await prisma.vendor.create({ data: { userId: users[2], businessName: "Isolated authorised CI market", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false } });
    vendor = merchant.id;
    const product = await prisma.product.create({ data: { vendorId: vendor, name: "Mutton curry cuts 1kg", category: "grocery", price: 20, stockRemaining: stock, dietaryEvidence: reviewedHalalEvidence } });
    await run({ users, vendor, product: product.id });
  } finally {
    await prisma.inventoryHold.deleteMany({ where: { booking: { userId: { in: users } } } });
    await prisma.booking.deleteMany({ where: { userId: { in: users } } });
    if (vendor) { await prisma.product.deleteMany({ where: { vendorId: vendor } }); await prisma.vendor.deleteMany({ where: { id: vendor } }); }
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
}

test("simultaneous edits to one cart version produce one winner and no silent overwrite", async () => fixture(async f => {
  await readCart(f.users[0]);
  const results = await Promise.allSettled([writeCart(f.users[0], 0, [{ productId: f.product, quantity: 1 }]), writeCart(f.users[0], 0, [])]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(results.filter(r => r.status === "rejected").length, 1);
  assert.equal((await readCart(f.users[0])).version, 1);
  assert.equal((await readCart(f.users[1])).version, 0);
}));

test("two buyers of the last counted unit create only one order; the loser cart rolls back and replay does not reserve twice", async () => fixture(async f => {
  const items = [{ productId: f.product, quantity: 1 }];
  const carts = await Promise.all(f.users.slice(0, 2).map(user => writeCart(user, 0, items)));
  const quotes = await Promise.all(carts.map(c => prepareQuote(c.userId, items, undefined, c.version)));
  const results = await Promise.allSettled(quotes.map(q => confirmQuote(q)));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const winner = results.findIndex(r => r.status === "fulfilled"), loser = 1 - winner;
  const booking = await confirmQuote(quotes[winner]);
  assert.equal(await prisma.booking.count({ where: { userId: { in: f.users } } }), 1);
  assert.equal(await prisma.orderLine.count({ where: { bookingId: booking.id } }), 1);
  assert.equal(await prisma.inventoryHold.count({ where: { bookingId: booking.id } }), 1);
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, 0);
  assert.deepEqual((await readCart(f.users[loser])).items, items);
  assert.equal((await readCart(f.users[loser])).committedCents, 0);
  assert.equal((await readCart(f.users[winner])).committedCents, 2000);
}));

test("an unpaid expired hold cancels before restoring stock, and repeated sweeps cannot double-restock", async () => fixture(async f => {
  const items = [{ productId: f.product, quantity: 1 }];
  const cart = await writeCart(f.users[0], 0, items);
  const booking = await confirmQuote(await prepareQuote(cart.userId, items, undefined, cart.version));
  const later = new Date(Date.now() + INVENTORY_HOLD_MS + 1000);
  assert.equal(await expireInventoryHolds(later), 1);
  assert.equal(await expireInventoryHolds(later), 0);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, "CANCELLED");
  assert.equal((await prisma.inventoryHold.findUniqueOrThrow({ where: { bookingId: booking.id } })).status, "RELEASED");
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, 1);
  assert.equal(await prisma.bookingEvent.count({ where: { bookingId: booking.id, event: "CANCELLED" } }), 1);
}));

test("payment recorded before expiry consumes stock; refunds never assume a physical return", async () => {
  for (const paymentStatus of ["PAID", "REFUNDED"] as const) await fixture(async f => {
    const items = [{ productId: f.product, quantity: 1 }];
    const cart = await writeCart(f.users[0], 0, items);
    const booking = await confirmQuote(await prepareQuote(cart.userId, items, undefined, cart.version));
    await prisma.booking.update({ where: { id: booking.id }, data: { paymentStatus } });
    assert.equal(await expireInventoryHolds(new Date(Date.now() + INVENTORY_HOLD_MS + 1000)), 0);
    assert.equal((await prisma.inventoryHold.findUniqueOrThrow({ where: { bookingId: booking.id } })).status, "CONSUMED");
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, 0);
  });
});

test("full-cart budget includes quoted delivery and previously committed merchant orders", async () => fixture(async f => {
  const second = await prisma.product.create({ data: { vendorId: f.vendor, name: "Rice 1kg", category: "grocery", price: 20 } });
  const all = [{ productId: f.product, quantity: 1 }, { productId: second.id, quantity: 1 }];
  const constraints = { budget: { maximumCents: 4500, inclusive: true, currency: "ZAR" } };
  const cart = await writeCart(f.users[0], 0, all, { constraints });
  await assert.rejects(assertCartQuote(cart.userId, cart.version, [all[0]], 3000, await commerceSelection(all.map(i => i.productId))), /spending limit/);
  await confirmQuote(await prepareQuote(cart.userId, [all[0]], undefined, cart.version));
  const remaining = await readCart(cart.userId);
  assert.deepEqual(remaining.items, [all[1]]);
  assert.equal(remaining.committedCents, 2000);
  await assert.rejects(writeCart(cart.userId, remaining.version, [{ productId: second.id, quantity: 2 }]), /spending limit/);
  assert.equal((await readCart(cart.userId)).version, remaining.version);
  await assert.rejects(assertCartQuote(cart.userId, remaining.version, [all[1]], 3000, await commerceSelection([second.id])), /spending limit/);
}, 2));

test("revoked product evidence between quote and confirmation cannot create an order", async () => fixture(async f => {
  const items = [{ productId: f.product, quantity: 1 }];
  const cart = await writeCart(f.users[0], 0, items, { constraints: { dietary: { halal: true } } });
  const quote = await prepareQuote(cart.userId, items, undefined, cart.version);
  const { Prisma } = await import("@prisma/client");
  await prisma.product.update({ where: { id: f.product }, data: { dietaryEvidence: Prisma.DbNull } });
  await assert.rejects(confirmQuote(quote), /product-specific evidence/);
  assert.equal(await prisma.booking.count({ where: { userId: f.users[0] } }), 0);
  assert.equal((await readCart(cart.userId)).version, cart.version);
}));

test("untracked inventory stays null and confirmation creates no invented stock hold", async () => fixture(async f => {
  const items = [{ productId: f.product, quantity: 1 }];
  const cart = await writeCart(f.users[0], 0, items);
  const quote = await prepareQuote(cart.userId, items, undefined, cart.version);
  assert.equal(quote.inventoryTracked, false);
  const booking = await confirmQuote(quote);
  assert.equal(await prisma.inventoryHold.count({ where: { bookingId: booking.id } }), 0);
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, null);
}, null));

test("database bounds reject negative counted stock and invalid reservation status", async () => fixture(async f => {
  await assert.rejects(prisma.product.update({ where: { id: f.product }, data: { stockRemaining: -1 } }));
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, 1);
  const booking = await prisma.booking.create({ data: { userId: f.users[0], type: "GROCERY", total: 20, totalCents: 2000 } });
  await assert.rejects(prisma.inventoryHold.create({ data: { bookingId: booking.id, items: [], status: "INVENTED", expiresAt: new Date() } }));
}));

test("signature curry composes catalogue planning, edited shared cart, signed approval, immutable lines and replay-safe stock against PostgreSQL", async () => fixture(async f => {
  // These are deliberately fabricated LOCAL CI products, never merchant/provider proof.
  const names = ["Potatoes 2kg", "Onions 1kg", "Tomatoes 1kg", "Ginger and garlic 100g", "Curry masala 100g",
    "Garam masala 100g", "Curry leaves 1 pack", "Sunflower oil 750ml", "White rice 1kg", "Dhania 1 bunch"];
  await prisma.product.createMany({ data: names.map(name => ({ vendorId: f.vendor, name, category: "grocery", price: 10,
    stockRemaining: 20, dietaryEvidence: reviewedHalalEvidence })) });
  const products = await prisma.product.findMany({ where: { vendorId: f.vendor } });
  const { buildMealPlan, readMealRequest, readMealFollowUp } = await import("../../lib/meal-plans");
  const { signQuote, verifyQuote } = await import("../../lib/agent-commerce");
  const catalogue = await commerceSelection(products.map(p => p.id));
  const request = "Noah, get me everything for a halal mutton curry for eight people.";
  const initial = buildMealPlan(readMealRequest(request)!, catalogue);
  assert.equal(initial.people, 8); assert.equal(initial.missing.length, 0);
  assert.equal(initial.stores.length, 1); assert.ok(initial.method?.includes("For 8"));
  assert.equal(initial.stores[0].items.find(i => i.productId === f.product)?.quantity, 2);
  const revised = buildMealPlan(readMealFollowUp("Actually make it for four", [request])!, catalogue);
  assert.equal(revised.people, 4); assert.equal(revised.missing.length, 0);
  assert.equal(revised.stores[0].items.find(i => i.productId === f.product)?.quantity, 1);
  const items = initial.stores.flatMap(store => store.items.map(i => ({ productId: i.productId, quantity: i.quantity })));
  const cart = await writeCart(f.users[0], 0, items, { constraints: { dietary: { halal: true }, budget: { currency: "ZAR", maximumCents: 20000, inclusive: true } } });
  const quoted = await prepareQuote(cart.userId, items, undefined, cart.version);
  const token = signQuote(quoted);
  assert.equal(await prisma.booking.count({ where: { userId: cart.userId } }), 0, "Planning, cart edits and signed quotation do not place orders");
  assert.throws(() => verifyQuote(token, f.users[1]), /quote|basket|review/i);
  const approved = verifyQuote(token, cart.userId);
  const booking = await confirmQuote(approved);
  assert.equal((await confirmQuote(approved)).id, booking.id);
  assert.equal(booking.totalCents, items.reduce((total, i) => total + catalogue.find(p => p.id === i.productId)!.priceCents * i.quantity, 0));
  assert.equal(booking.paymentStatus, "UNPAID", "Order confirmation must not invent payment success");
  assert.equal(await prisma.orderLine.count({ where: { bookingId: booking.id } }), items.length);
  assert.deepEqual((await readCart(cart.userId)).items, []);
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: f.product } })).stockRemaining, 18);
  assert.equal(await prisma.inventoryHold.count({ where: { bookingId: booking.id } }), 1);
}, 20));
