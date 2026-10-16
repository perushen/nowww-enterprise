import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Explicit disposable database opt-in required");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname));
assert.match(database.pathname, /^\/nowww_noah_[a-z0-9_]+$/, "Use an isolated Noah database, never the earlier candidate database");
Object.assign(process.env, { NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_ALLOW_EXTERNAL_AI: "false", NOAH_PUBLIC_RESEARCH_ENABLED: "false", NODE_ENV: "test", NOAH_QUOTE_SECRET: "synthetic-isolated-noah-database-key-never-deployed" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const { prisma } = await import("../lib/prisma");
const { POST } = await import("../app/api/agent/order/route");
const commerce = await import("../lib/agent-commerce");
const run = randomUUID();
const customer = `noah-customer-${run}`, merchantUser = `noah-merchant-${run}`, vendorId = `noah-vendor-${run}`, productId = `noah-product-${run}`;
const results: Array<{ test: string; passed: boolean }> = [];
const assertRun = async (name: string, fn: () => Promise<void>) => { await fn(); results.push({ test: name, passed: true }); };
const sourceManifest = Object.fromEntries(["lib/noah-answer.ts", "lib/noah/branches.ts", "lib/noah/research.ts", "lib/noah/opening-hours.ts", "lib/agent-commerce.ts", "app/api/agent/order/route.ts", "app/api/agent/confirm/route.ts", "scripts/verify-noah-concierge-database.mts"].map(path => [path, createHash("sha256").update(readFileSync(path)).digest("hex")]));
try {
  await prisma.user.createMany({ data: [
    { id: customer, email: `${customer}@example.invalid`, phone: customer, name: "Synthetic Noah customer" },
    { id: merchantUser, email: `${merchantUser}@example.invalid`, phone: merchantUser, name: "Synthetic Noah merchant", role: "VENDOR", address: { city: "Umkomaas", address: "Synthetic pickup, Umkomaas" } },
  ] });
  await prisma.vendor.create({ data: { id: vendorId, userId: merchantUser, businessName: "Synthetic Noah database branch", services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: false } });
  await prisma.product.create({ data: { id: productId, vendorId, name: "Synthetic milk 2L", price: 29.99, category: "Grocery", available: true, priceConfirmed: true } });
  await assertRun("actual HTTP handler → real Prisma branch address → unknown opening hours; no writes or claimed payment", async () => {
    const before = await prisma.booking.count({ where: { userId: customer } });
    const response = await POST(new Request("https://nowww.invalid/api/agent/order", { method: "POST", body: JSON.stringify({ message: "What's open now in Umkomaas?" }) }));
    assert.equal(response.status, 200);
    const answer = await response.json();
    const card = answer.research.cards.find((item: { id: string }) => item.id === vendorId);
    assert.ok(card);
    assert.equal(card.openingHours.status, "unknown");
    assert.equal(answer.research.checked, false);
    assert.equal(card.sourceUrl, null);
    assert.equal(answer.bookingId, null);
    assert.equal(await prisma.booking.count({ where: { userId: customer } }), before);
  });
  await assertRun("branch location is persisted evidence, not personalized storefront naming", async () => {
    const { loadNoahResearchBranches } = await import("../lib/noah/branches");
    assert.ok((await loadNoahResearchBranches("Umkomaas")).some(item => item.id === vendorId));
    await prisma.user.update({ where: { id: merchantUser }, data: { address: { city: "Durban" } } });
    assert.ok(!(await loadNoahResearchBranches("Umkomaas")).some(item => item.id === vendorId));
  });
  await assertRun("twelve concurrent confirmations preserve one booking, one immutable snapshot and no payment success", async () => {
    const quote = await commerce.prepareQuote(customer, [{ productId, quantity: 2 }]);
    const token = commerce.signQuote(quote);
    const confirmations = await Promise.allSettled(Array.from({ length: 12 }, () => commerce.confirmQuote(commerce.verifyQuote(token, customer))));
    const failures = confirmations.filter(item => item.status === "rejected");
    assert.equal(failures.length, 0, `${failures.length} confirmations failed: ${failures.map(item => String(item.reason)).join("; ")}`);
    assert.ok(confirmations.every(item => item.status === "fulfilled" && item.value.id === `noah_${quote.id}`));
    assert.equal(await prisma.booking.count({ where: { userId: customer } }), 1);
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: `noah_${quote.id}` } });
    assert.equal(booking.totalCents, 5998);
    assert.notEqual(booking.paymentStatus, "SUCCEEDED");
    const lines = await prisma.orderLine.findMany({ where: { bookingId: booking.id } });
    assert.equal(lines.length, 1);
    assert.equal(lines[0].quantity, 2);
    assert.equal(lines[0].lineTotalCents, 5998);
    await prisma.product.update({ where: { id: productId }, data: { price: 89.99 } });
    assert.equal((await commerce.confirmQuote(quote)).id, booking.id, "retry recovers the original immutable order after later catalogue changes");
    assert.equal((await prisma.orderLine.findFirstOrThrow({ where: { bookingId: booking.id } })).unitCents, 2999);
  });
  mkdirSync("coverage/noah-database", { recursive: true });
  writeFileSync("coverage/noah-database/report.json", JSON.stringify({ runAt: new Date().toISOString(), database: database.pathname.slice(1), integration: "real loopback PostgreSQL; synthetic rows; no providers or staging", sourceManifest, results }, null, 2));
  console.log(JSON.stringify({ passed: results.length, results }));
} finally {
  const bookings = await prisma.booking.findMany({ where: { userId: customer }, select: { id: true } });
  const ids = bookings.map(item => item.id);
  await prisma.bookingEvent.deleteMany({ where: { bookingId: { in: ids } } });
  await prisma.ledgerEntry.deleteMany({ where: { bookingId: { in: ids } } });
  await prisma.orderLine.deleteMany({ where: { bookingId: { in: ids } } });
  await prisma.booking.deleteMany({ where: { userId: customer } });
  await prisma.product.deleteMany({ where: { vendorId } });
  await prisma.vendor.deleteMany({ where: { id: vendorId } });
  await prisma.user.deleteMany({ where: { id: { in: [customer, merchantUser] } } });
  await prisma.$disconnect();
}
