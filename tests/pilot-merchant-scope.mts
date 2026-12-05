import assert from "node:assert/strict";
import test, { beforeEach, after } from "node:test";
import { PILOT_MERCHANT_IDS, pilotMerchantScopeEnabled, pilotMerchantVisible } from "../lib/pilot-merchant-scope";
import { storefrontArea, storefrontBrandName } from "../lib/storefront-identity";

const previousScope = process.env.NOWWW_PILOT_MERCHANT_SCOPE;
Object.assign(process.env, { NODE_ENV: "test" });
const merchants = [
  { id: PILOT_MERCHANT_IDS[0], businessName: "FreshStop Umkomaas" },
  { id: PILOT_MERCHANT_IDS[1], businessName: "Food Lover's Market" },
  // A matching brand name must not grant an unrelated merchant visibility.
  { id: "unapproved-by-scope", businessName: "FreshStop Other Store" },
].map((merchant, index) => ({ ...merchant, approvalStatus: "APPROVED", proposalOnly: true, services: ["GROCERY"], featured: false, logoUrl: null, logoOnDark: null,
  user: { address: null as null | { lat: number; lng: number } }, _count: { products: 1 },
  products: [{ id: `product-${index}`, name: `Groceries ${index}`, available: true, price: 10, priceConfirmed: true, category: "Grocery", servedHot: false, stockRemaining: null }],
}));
const products = merchants.flatMap(vendor => vendor.products.map(product => ({ ...product, vendorId: vendor.id, vendor })));
type ProductQuery = { where: { id?: { in: string[] }; vendor: { approvalStatus: string; id?: { in: string[] } } } };
let productQueries: ProductQuery[] = [];
let vendorQueries: Array<{ where: { approvalStatus: string; AND: Array<{ id?: { in: string[] } }> } }> = [];
Object.assign(globalThis, { prisma: {
  product: { findMany: async (args: ProductQuery) => {
    productQueries.push(args);
    return products.filter(product => !args.where.id || args.where.id.in.includes(product.id));
  } },
  vendor: { findMany: async (args: typeof vendorQueries[number]) => { vendorQueries.push(args); return merchants; } },
  booking: { findUnique: async () => null },
} });
const commerce = await import("../lib/agent-commerce");
const catalog = await import("../app/api/vendors/catalog/route");
const { answerFromCatalogue } = await import("../lib/noah-answer");
beforeEach(() => { delete process.env.NOWWW_PILOT_MERCHANT_SCOPE; productQueries = []; vendorQueries = []; });
after(() => { if (previousScope === undefined) delete process.env.NOWWW_PILOT_MERCHANT_SCOPE; else process.env.NOWWW_PILOT_MERCHANT_SCOPE = previousScope; });

test("default pilot scope uses stable IDs; a matching name cannot widen it", () => {
  assert.equal(pilotMerchantScopeEnabled(), true);
  for (const id of PILOT_MERCHANT_IDS) assert.equal(pilotMerchantVisible(id), true);
  assert.equal(pilotMerchantVisible("unapproved-by-scope"), false);
  process.env.NOWWW_PILOT_MERCHANT_SCOPE = "typo";
  assert.equal(pilotMerchantVisible("unapproved-by-scope"), false);
});
test("production cannot restore other public merchants through an environment flag", () => {
  process.env.NOWWW_PILOT_MERCHANT_SCOPE = "all";
  Object.assign(process.env, { NODE_ENV: "production" });
  try { assert.equal(pilotMerchantVisible("unapproved-by-scope"), false); }
  finally { Object.assign(process.env, { NODE_ENV: "test" }); }
});
test("public browse and direct storefront hide outsiders while retaining both proposal brands", async () => {
  const data = await (await catalog.GET(new Request("https://nowww.co.za/api/vendors/catalog"))).json();
  assert.deepEqual(data.merchants.map((merchant: { id: string }) => merchant.id), [...PILOT_MERCHANT_IDS]);
  assert.ok(data.merchants.every((merchant: { proposalOnly: boolean }) => merchant.proposalOnly));
  assert.equal(vendorQueries[0].where.approvalStatus, "APPROVED");
  assert.deepEqual(vendorQueries[0].where.AND[0].id?.in, [...PILOT_MERCHANT_IDS]);
  const outside = await (await catalog.GET(new Request("https://nowww.co.za/api/vendors/catalog?merchant=unapproved-by-scope"))).json();
  assert.equal(outside.merchants.length, 0);
  const allowed = await (await catalog.GET(new Request(`https://nowww.co.za/api/vendors/catalog?merchant=${PILOT_MERCHANT_IDS[1]}`))).json();
  assert.equal(allowed.merchants[0].id, PILOT_MERCHANT_IDS[1]);
});
test("brand catalogues remain area independent even with the legacy pilot pickup saved", async () => {
  const fresh = merchants[0];
  const previous = fresh.user.address;
  try {
    fresh.user.address = { lat: -30.2, lng: 30.8 };
    for (const area of ["lat=-30.2&lng=30.8", "lat=-33.9&lng=18.4", "lat=-26.2&lng=28.1"]) {
      const data = await (await catalog.GET(new Request(`https://nowww.co.za/api/vendors/catalog?${area}`))).json();
      assert.equal(data.located, true);
      assert.deepEqual(data.merchants.map((m: { businessName: string }) => m.businessName), ["FreshStop", "Food Lover's Market"]);
      for (const merchant of data.merchants) {
        assert.equal(merchant.branchSelectionRequired, true);
        assert.equal(merchant.city, null);
        assert.equal(merchant.distanceKm, null);
        assert.equal(merchant.deliversToYou, null);
      }
    }
    assert.equal((await commerce.commerceCatalogue())[0].merchant, "FreshStop");
    const direct = await (await catalog.GET(new Request(`https://nowww.co.za/api/vendors/catalog?merchant=${fresh.id}`))).json();
    assert.equal(direct.merchants[0].businessName, "FreshStop");
    assert.equal(direct.merchants[0].id, fresh.id, "Existing shared links retain their stable identity");
  } finally { fresh.user.address = previous; }
});
test("brand presentation never rewrites an operational branch or an unrelated merchant", () => {
  assert.equal(storefrontBrandName(PILOT_MERCHANT_IDS[0], false), null);
  assert.equal(storefrontBrandName("other", true), null);
  assert.equal(storefrontArea(" Durban ", null), "Durban");
  assert.equal(storefrontArea("Durban", { label: " Cape Town " }), "Cape Town");
});
test("shared Noah and WhatsApp product discovery and explicit product selection exclude outsiders", async () => {
  assert.deepEqual((await commerce.commerceCatalogue()).map(product => product.vendorId), [...PILOT_MERCHANT_IDS]);
  assert.deepEqual(await commerce.commerceSelection(["product-2"]), []);
  assert.equal((await commerce.commerceSelection(["product-1"]))[0].vendorId, PILOT_MERCHANT_IDS[1]);
  assert.equal(productQueries[0].where.vendor.approvalStatus, "APPROVED");
  assert.deepEqual(productQueries[0].where.vendor.id?.in, [...PILOT_MERCHANT_IDS]);
  await assert.rejects(commerce.prepareQuote("synthetic", [{ productId: "product-2", quantity: 1 }]), /no longer available/);
});
test("located browse retains an unlocated proposal without claiming delivery coverage", async () => {
  const freshStop = merchants[0], foodLovers = merchants[1];
  const previousFreshStopProposal = freshStop.proposalOnly, previousFreshStopAddress = freshStop.user.address;
  const previousFoodLoversProposal = foodLovers.proposalOnly;
  try {
    freshStop.proposalOnly = false;
    freshStop.user.address = { lat: -26.2, lng: 28.1 }; // Outside the shopper's pilot area.
    const url = "https://nowww.co.za/api/vendors/catalog?lat=-30.2&lng=30.8";
    const data = await (await catalog.GET(new Request(url))).json();
    assert.deepEqual(data.merchants.map((merchant: { id: string }) => merchant.id), [PILOT_MERCHANT_IDS[1]]);
    assert.equal(data.merchants[0].proposalOnly, true);
    assert.equal(data.merchants[0].distanceKm, null);
    assert.equal(data.merchants[0].deliversToYou, null);
    foodLovers.proposalOnly = false;
    const live = await (await catalog.GET(new Request(url))).json();
    assert.equal(live.merchants.length, 0, "Unlocated live merchants still require estimated coverage");
  } finally {
    freshStop.proposalOnly = previousFreshStopProposal; freshStop.user.address = previousFreshStopAddress;
    foodLovers.proposalOnly = previousFoodLoversProposal;
  }
});
test("visible proposal merchants still cannot create orders", async () => {
  const quote = await commerce.prepareQuote("synthetic", [{ productId: "product-1", quantity: 1 }]);
  assert.equal(quote.proposalOnly, true);
  await assert.rejects(commerce.confirmQuote(quote), /pilot store/);
});
test("web and WhatsApp Noah answers use the same two-merchant catalogue", async () => {
  // Proposal merchants are visible in browse but cannot supply checkout picks.
  const previous = merchants.map(merchant => merchant.proposalOnly);
  try {
    for (const channel of ["web", "whatsapp"] as const) {
      const answer = await answerFromCatalogue({ message: "groceries", history: [], channel });
      assert.equal(answer.products.length, 0, channel);
    }
    merchants.forEach(merchant => { merchant.proposalOnly = false; });
    for (const channel of ["web", "whatsapp"] as const) {
      const answer = await answerFromCatalogue({ message: "groceries", history: [], channel });
      assert.deepEqual(answer.products.map(product => product.vendorId), [...PILOT_MERCHANT_IDS], channel);
    }
  } finally {
    merchants.forEach((merchant, index) => { merchant.proposalOnly = previous[index]; });
  }
});
test("explicit all opt-out restores broad discovery without changing approvals", async () => {
  process.env.NOWWW_PILOT_MERCHANT_SCOPE = "all";
  assert.equal(pilotMerchantScopeEnabled(), false);
  assert.equal((await commerce.commerceCatalogue()).length, 3);
  const data = await (await catalog.GET(new Request("https://nowww.co.za/api/vendors/catalog"))).json();
  assert.equal(data.merchants.length, 3);
  assert.equal(productQueries[0].where.vendor.approvalStatus, "APPROVED");
  assert.equal(vendorQueries[0].where.approvalStatus, "APPROVED");
  assert.equal("AND" in vendorQueries[0].where, false, "Opt-out restores the original broad-discovery query without an empty filter");
});
