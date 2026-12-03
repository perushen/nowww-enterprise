import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { base, launchFixtures, fixtureContext, checkThemeLayout } from "./browser-fixtures.mjs";

// Actual Next request + actual disposable PostgreSQL, with no assistant-answer
// interception. Only profile/notification shell requests use synthetic responses.
assert.equal(process.env.NOWWW_INTEGRATION_TEST, "1", "Explicit disposable-database opt-in required");
assert.notEqual(process.env.NODE_ENV, "production", "Synthetic fixture process must not run in production mode");
const database = new URL(process.env.DATABASE_URL ?? "postgresql://localhost/missing");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(database.hostname));
const databaseName = database.pathname.slice(1);
const isolatedNoahDatabase = /^nowww_noah_[a-z0-9_]+$/.test(databaseName);
const explicitlyNamedWebDatabase = /^nowww_web_[0-9]{8}$/.test(databaseName) && process.env.NOWWW_INTEGRATION_DATABASE_NAME === databaseName;
assert.ok(isolatedNoahDatabase || explicitlyNamedWebDatabase, "Use an isolated Noah database or an explicitly named dated web-acceptance database");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: database.href }) });
const vendorId = "vendor_foodlovers_proposal"; // Actual production discovery allowlist.
const run = randomUUID();
const userId = `noah-browser-merchant-${run}`;
const productId = `noah-browser-product-${run}`;
const title = "Synthetic database proposal branch";
const paths = ["app/api/agent/order/route.ts", "lib/noah-answer.ts", "lib/noah/branches.ts", "lib/noah/research.ts", "lib/noah/opening-hours.ts", "lib/noah/capabilities.ts", "lib/noah/task-state.ts", "lib/noah/privacy.ts", "lib/noah-context.ts", "components/agent/agent-order.tsx", "components/agent/use-noah.ts", "components/agent/noah-thread.tsx", "components/agent/noah-response-cards.tsx", "components/agent/noah-conversation.module.css", "scripts/browser-fixtures.mjs", "scripts/verify-noah-data-path-browser.mjs"];
const manifest = () => Object.fromEntries(paths.map(path => [path, createHash("sha256").update(readFileSync(new URL("../" + path, import.meta.url))).digest("hex")]));
const sourceManifest = manifest();
const results = [], exchanges = [];
let fixtures, seeded = false;
const startedAt = new Date().toISOString();
try {
  assert.equal(await prisma.vendor.findUnique({ where: { id: vendorId } }), null, "Refuse to replace any existing merchant, even in the disposable database");
  await prisma.$transaction(async tx => {
    await tx.user.create({ data: { id: userId, email: `${userId}@example.invalid`, phone: userId, name: "Synthetic browser merchant", role: "VENDOR", address: { city: "Umkomaas", address: "Synthetic pickup, Umkomaas" } } });
    await tx.vendor.create({ data: { id: vendorId, userId, businessName: title, services: ["GROCERY"], approvalStatus: "APPROVED", proposalOnly: true } });
    await tx.product.create({ data: { id: productId, vendorId, name: "Synthetic browser milk", price: 29.99, category: "grocery", available: true, priceConfirmed: false } });
  });
  seeded = true;
  fixtures = await launchFixtures("noah-data-path-browser");
  rmSync(`${fixtures.output}/report.json`, { force: true });
  for (const theme of ["light", "dark"]) {
    const { context, page, errors } = await fixtureContext(fixtures.browser, 390, theme);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      // This is the sole API passthrough. No JSON answer is synthesized here.
      await page.route("**/api/agent/order", route => route.continue());
      await page.goto(new URL("/agent", base).href);
      const input = page.getByLabel("Message Noah", { exact: true });
      await input.waitFor();
      async function send(message) {
        const pending = page.waitForResponse(response => new URL(response.url()).pathname === "/api/agent/order" && response.request().method() === "POST");
        await input.fill(message);
        await input.press("Enter");
        const response = await pending;
        assert.equal(response.status(), 200);
        const answer = await response.json();
        exchanges.push({ theme, request: response.request().postDataJSON(), status: response.status(), answer });
        assert.equal(answer.bookingId, null);
        assert.equal(answer.research.providerState, "disabled", "Server must have public research disabled; no external provider is authorized");
        assert.equal(answer.research.checked, false);
        assert.deepEqual(answer.research.sources, []);
        return answer;
      }
      const missing = await send("What's open now?");
      assert.equal(missing.research.status, "needs_location");
      assert.match(missing.reply, /which (?:town|area|city)/i);
      await page.getByText(missing.reply, { exact: true }).first().waitFor();
      const answer = await send("What's open now in Umkomaas?");
      const card = answer.research.cards.find(item => item.id === vendorId);
      assert.ok(card, "Actual server must discover the fixture's persisted town through Prisma");
      assert.equal(card.title, title);
      assert.equal(card.openingHours.status, "unknown");
      assert.equal(card.sourceUrl, null);
      assert.equal(card.retrievedAt, null);
      assert.equal(card.orderEligibility.status, "unavailable");
      assert.match(card.orderEligibility.reason, /proposal|preview/i);
      assert.equal(card.nextAction.url, `/merchants/${vendorId}`);
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      await page.getByText("Hours unknown", { exact: true }).first().waitFor();
      await page.getByText(card.orderEligibility.reason, { exact: true }).waitFor();
      const article = page.locator("article").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await article.locator("summary").click();
      await page.getByText("Source publication time unverified", { exact: false }).waitFor();
      assert.equal(await article.locator(`a[href="/merchants/${vendorId}"]`).count(), 1);
      await checkThemeLayout(page, theme);
      await input.evaluate(element => element.blur());
      await page.screenshot({ path: `${fixtures.output}/${theme}-actual-next-prisma-390.png`, fullPage: true });
      assert.deepEqual(errors, []);
      assert.equal(await prisma.booking.count({ where: { vendorId } }), 0);
      results.push({ test: "actual UI → Next order route → persisted Prisma branch; missing location, unknown hours, proposal unavailable and listing handoff", theme, width: 390, passed: true });
    } finally { await context.close(); }
  }
  assert.deepEqual(manifest(), sourceManifest, "Source changed during the data-path run");
} finally {
  if (fixtures) await fixtures.browser.close();
  if (seeded) {
    assert.equal(await prisma.booking.count({ where: { vendorId } }), 0, "A read-only discovery journey must not create a booking");
    const owned = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { userId: true } });
    assert.equal(owned?.userId, userId, "Cleanup must never touch another fixture owner's merchant");
    await prisma.$transaction(async tx => {
      await tx.product.deleteMany({ where: { id: productId, vendorId } });
      await tx.vendor.delete({ where: { id: vendorId } });
      await tx.user.delete({ where: { id: userId } });
    });
  }
  await prisma.$disconnect();
}
assert.equal(results.length, 2);
writeFileSync(`${fixtures.output}/report.json`, JSON.stringify({ complete: true, startedAt, finishedAt: new Date().toISOString(), target: base.origin, database: database.pathname.slice(1), scope: "actual rendered web UI + actual Next request + actual Prisma/PostgreSQL; synthetic proposal data; no answer spoofing", mockedBoundaries: ["profile unauthenticated response", "notification shell responses", "all other unconfigured APIs blocked"], externalBrowserRequestsBlocked: true, publicResearchProvider: "disabled (verified in each actual response)", liveProviderVerified: false, expectedChecks: 2, sourceManifest, results, exchanges, fixturesCleaned: true }, null, 2));
console.log(JSON.stringify({ passed: results.length, report: `${fixtures.output}/report.json` }));
