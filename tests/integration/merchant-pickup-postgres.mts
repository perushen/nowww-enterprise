import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Dedicated database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname));
assert.equal(database.pathname, "/nowww_ci");
assert.equal(database.search, "", "Integration identity may not be overridden by URL query fields");
Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_ci", NOAH_QUOTE_SECRET: "isolated-ci-pickup-secret-long-enough-for-hmac" });
const { prisma } = await import("../../lib/prisma");
const { Prisma } = await import("@prisma/client");
const { lockMerchantPickup, assertCheckoutPickup } = await import("../../lib/merchant-pickup");
const { prepareQuote, confirmQuote } = await import("../../lib/agent-commerce");
after(() => prisma.$disconnect());
const pickup = { address: "Synthetic CI merchant door", lat: -30.2, lng: 30.8 };
async function fixture(run: (f: { owner: string; buyer: string; vendor: string; product: string }) => Promise<void>) {
  const owner = randomUUID(), buyer = randomUUID(); let vendor = "";
  try {
    await prisma.user.createMany({ data: [owner, buyer].map(id => ({ id, email: `${id}@example.invalid`, phone: id, name: "Synthetic pickup CI", address: pickup })) });
    vendor = (await prisma.vendor.create({ data: { userId: owner, businessName: "Isolated authorised pickup CI", services: ["GROCERY"], approvalStatus: "APPROVED", pickupVerified: true } })).id;
    const product = await prisma.product.create({ data: { vendorId: vendor, name: "Synthetic pantry box", category: "grocery", price: 20, stockRemaining: null } });
    await run({ owner, buyer, vendor, product: product.id });
  } finally {
    await prisma.booking.deleteMany({ where: { userId: buyer } });
    if (vendor) { await prisma.product.deleteMany({ where: { vendorId: vendor } }); await prisma.vendor.deleteMany({ where: { id: vendor } }); }
    await prisma.user.deleteMany({ where: { id: { in: [owner, buyer] } } });
  }
}
test("unverified pin fails before paid road routing, while collection remains possible", async () => fixture(async f => {
  await prisma.vendor.update({ where: { id: f.vendor }, data: { pickupVerified: false } });
  const previousFetch = globalThis.fetch; let requests = 0;
  globalThis.fetch = async () => { requests++; throw new Error("No external service is used by this CI test"); };
  try {
    await assert.rejects(prepareQuote(f.buyer, [{ productId: f.product, quantity: 1 }], { address: "Synthetic buyer", lat: -30.21, lng: 30.81 }), /needs verification/);
    assert.equal(requests, 0);
    const collection = await prepareQuote(f.buyer, [{ productId: f.product, quantity: 1 }]);
    assert.equal(collection.fulfillment, "collection");
    assert.equal((await confirmQuote(collection)).fulfillment, "collection");
  } finally { globalThis.fetch = previousFetch; }
}));
test("legacy untracked delivery checkout cannot reuse a moved or unverified pin; collection unaffected", async () => fixture(async f => {
  const delivery = { vendorId: f.vendor, fulfillment: "delivery", pickup };
  await assertCheckoutPickup(delivery);
  await prisma.vendor.update({ where: { id: f.vendor }, data: { pickupVerified: false } });
  await assert.rejects(assertCheckoutPickup(delivery), /needs verification/);
  await assertCheckoutPickup({ ...delivery, fulfillment: "collection" });
  await prisma.user.update({ where: { id: f.owner }, data: { address: { ...pickup, lat: -30.21 } } });
  await prisma.vendor.update({ where: { id: f.vendor }, data: { pickupVerified: true } });
  await assert.rejects(assertCheckoutPickup(delivery), /changed/);
  await assertCheckoutPickup({ ...delivery, pickup: { ...pickup, lat: -30.21 } });
}));
test("owner's uncommitted pin move blocks final authorisation and then rejects without creating an order", async () => fixture(async f => {
  let release!: () => void, ownerReady!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { ownerReady = resolve; });
  const owner = prisma.$transaction(async tx => {
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "id" = ${f.vendor} FOR UPDATE`);
    await tx.user.update({ where: { id: f.owner }, data: { address: { ...pickup, lat: -30.21 } } });
    await tx.vendor.update({ where: { id: f.vendor }, data: { pickupVerified: false } });
    ownerReady(); await held;
  }, { timeout: 15000 });
  await ready;
  const authorisation = prisma.$transaction(async tx => {
    await lockMerchantPickup(tx, f.vendor, pickup);
    return tx.booking.create({ data: { userId: f.buyer, vendorId: f.vendor, type: "GROCERY", total: 20, fulfillment: "delivery", pickup } });
  }, { timeout: 15000 });
  // Attach rejection handling now so a failing assertion cannot leak a promise.
  const rejected = assert.rejects(authorisation, /needs verification|changed/);
  void rejected.catch(() => undefined);
  try {
    let blocked = false;
    for (let attempt = 0; attempt < 250; attempt++) {
      const waiters = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`SELECT count(*) AS count FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%Vendor%' AND query LIKE '%FOR SHARE%'`);
      if (Number(waiters[0].count) > 0) { blocked = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(blocked, true, "Final authorisation must wait on the owner's merchant row lock");
  } finally { release(); }
  await owner; await rejected;
  assert.equal(await prisma.booking.count({ where: { userId: f.buyer } }), 0);
}));
test("legacy no-cart untracked products are revalidated under lock before order commit", async () => {
  for (const change of [{ price: 21 }, { priceConfirmed: false }]) await fixture(async f => {
    const quote = await prepareQuote(f.buyer, [{ productId: f.product, quantity: 1 }]);
    assert.equal(quote.inventoryTracked, false); assert.equal(quote.cartVersion, undefined);
    let release!: () => void, writerReady!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { writerReady = resolve; });
    const writer = prisma.$transaction(async tx => {
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Product" WHERE "id" = ${f.product} FOR UPDATE`);
      await tx.product.update({ where: { id: f.product }, data: change });
      writerReady(); await held;
    }, { timeout: 15000 });
    await ready;
    const confirmed = confirmQuote(quote);
    const rejected = assert.rejects(confirmed, /product or its price changed/); void rejected.catch(() => undefined);
    try {
      let blocked = false;
      for (let attempt = 0; attempt < 250; attempt++) {
        const waiters = await prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`SELECT count(*) AS count FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%Product%' AND query LIKE '%FOR UPDATE%'`);
        if (Number(waiters[0].count) > 0) { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(blocked, true, "Even untracked inventory must wait on final product verification");
    } finally { release(); }
    await writer; await rejected;
    assert.equal(await prisma.booking.count({ where: { userId: f.buyer } }), 0);
    assert.equal(await prisma.orderLine.count({ where: { vendorId: f.vendor } }), 0);
    assert.equal(await prisma.inventoryHold.count({ where: { booking: { vendorId: f.vendor } } }), 0);
  });
});
