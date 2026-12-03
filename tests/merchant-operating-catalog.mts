import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_PILOT_MERCHANT_SCOPE: "all" });
type Row = Record<string, unknown>;
const day = () => new Date(Date.now() + 7_200_000).toISOString().slice(0, 10);
function policy(open = true, capacity = 2) {
  const intervals = open ? [{ open: "00:00", close: "24:00" }] : [];
  return { version: 1, timeZone: "Africa/Johannesburg", weekly: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [String(i), intervals])), overrides: { [day()]: intervals }, maxActiveOrders: capacity, maxOrderCents: 100_000 };
}
function vendor(id: string, overrides: Row = {}) {
  return { id, businessName: `Synthetic ${id}`, services: ["GROCERY"], proposalOnly: false, featured: false, logoUrl: null, logoOnDark: false,
    acceptingOrders: true, operatingPolicy: policy(), operatingRevision: 55, proposalNote: "private proposal note", approvalNote: "private approval note", approvedById: "private operator actor",
    user: { address: { city: "Synthetic Town" } }, _count: { products: 1 }, products: [{ id: `${id}-rice`, name: "Synthetic rice", price: 30, category: "GROCERY", available: true }], ...overrides };
}
let rows: ReturnType<typeof vendor>[] = [];
let obligations: Array<{ vendorId: string; status: string; paymentStatus: string }> = [];
let queries: Row[] = [];
let unreadable = false;
let catalogueFailure = false;
Object.assign(globalThis, { prisma: {
  serviceIntakeControl: { findMany: async () => ["GLOBAL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"].map(scope => ({ scope, accepting: true, revision: 0 })) },
  vendor: { findMany: async () => { if (catalogueFailure) throw new Error("Missing column Vendor.operatingPolicy on internal-preview-db.example using token_catalogue_private"); return rows; } },
  booking: { groupBy: async (query: Row) => {
    queries.push(query);
    if (unreadable) throw new Error("private capacity query failure");
    const where = query.where as { vendorId: { in: string[] }; status: { notIn: string[] } };
    assert.deepEqual(Object.keys(where).sort(), ["status", "vendorId"]);
    assert.deepEqual(where.status.notIn, ["CANCELLED", "COMPLETED"]);
    assert.equal("take" in query, false); assert.equal("skip" in query, false);
    assert.deepEqual(query.by, ["vendorId"]); assert.deepEqual(query._count, { _all: true });
    const counts = new Map<string, number>();
    for (const row of obligations) if (where.vendorId.in.includes(row.vendorId) && !where.status.notIn.includes(row.status)) counts.set(row.vendorId, (counts.get(row.vendorId) ?? 0) + 1);
    return [...counts].map(([vendorId, count]) => ({ vendorId, _count: { _all: count } }));
  } },
} });
const { GET } = await import("../app/api/vendors/catalog/route");
async function read() {
  const response = await GET(new Request("https://nowww.example/api/vendors/catalog?service=GROCERY"));
  assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  return response.json();
}
beforeEach(() => { rows = [vendor("synthetic-store")]; obligations = []; queries = []; unreadable = false; catalogueFailure = false; delete process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED; });

test("public catalogue query failures are generic and uncached without exposing internal values", async () => {
  catalogueFailure = true;
  const response = await GET(new Request("https://nowww.example/api/vendors/catalog?service=GROCERY"));
  const body = await response.json();
  assert.doesNotMatch(JSON.stringify(body), /token_catalogue_private|internal-preview-db|operatingPolicy|5432/);
  assert.equal(response.status, 503);
  assert.deepEqual(body, { error: "Catalogue unavailable. Please try again later." });
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
});

test("public operating projection contains only current ordering facts, with no private policy, actors or capacity counts", async () => {
  const body = await read(); const availability = body.merchants[0].operating;
  assert.deepEqual(Object.keys(availability).sort(), ["canRequestNewOrder", "checkedAt", "reason", "status"]);
  assert.equal(availability.status, "OPEN"); assert.equal(availability.canRequestNewOrder, true); assert.ok(Number.isFinite(Date.parse(availability.checkedAt)));
  assert.doesNotMatch(JSON.stringify(body), /private|operatingRevision|maxActiveOrders|maxOrderCents|activeOrders|approvedById|operatingPolicy/);
  assert.equal(body.merchants[0].products[0].name, "Synthetic rice");
});

test("a pause changes the next uncached read, while catalogue items remain browsable", async () => {
  assert.equal((await read()).merchants[0].operating.status, "OPEN");
  rows[0].acceptingOrders = false;
  const body = await read(); assert.equal(body.merchants[0].operating.status, "PAUSED"); assert.equal(body.merchants[0].operating.canRequestNewOrder, false);
  assert.equal(body.merchants[0].products.length, 1);
});

test("approved closed hours and complete nonterminal capacity cohorts block new requests", async () => {
  rows[0].operatingPolicy = policy(false);
  assert.equal((await read()).merchants[0].operating.status, "CLOSED");
  rows[0].operatingPolicy = policy();
  obligations = [
    { vendorId: rows[0].id, status: "PENDING", paymentStatus: "UNPAID" },
    { vendorId: rows[0].id, status: "IN_PROGRESS", paymentStatus: "REFUNDED" },
    ...Array.from({ length: 150 }, () => ({ vendorId: rows[0].id, status: "COMPLETED", paymentStatus: "PAID" })),
    { vendorId: "other-store", status: "PENDING", paymentStatus: "PAID" },
  ];
  const body = await read(); assert.equal(body.merchants[0].operating.status, "AT_CAPACITY"); assert.equal(body.merchants[0].operating.canRequestNewOrder, false);
  assert.doesNotMatch(JSON.stringify(body.merchants[0].operating), /150|152|REFUNDED|UNPAID|other-store/);
});

test("all visible operational merchants share one bounded aggregate, rather than N+1 counts", async () => {
  rows = Array.from({ length: 60 }, (_, i) => vendor(`synthetic-${i}`));
  const body = await read(); assert.equal(body.merchants.length, 60); assert.equal(queries.length, 1);
  assert.equal(((queries[0].where as Row).vendorId as { in: string[] }).in.length, 60);
});

test("unknown compatibility permits draft requests without presenting unreviewed policy as open", async () => {
  rows[0].operatingPolicy = null as unknown as ReturnType<typeof policy>;
  let value = (await read()).merchants[0].operating;
  assert.equal(value.status, "UNKNOWN"); assert.equal(value.canRequestNewOrder, true); assert.match(value.reason, /unverified/);
  process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED = "true";
  value = (await read()).merchants[0].operating; assert.equal(value.status, "UNKNOWN"); assert.equal(value.canRequestNewOrder, false);
});

test("malformed policy, unreadable capacity and malformed configuration stay unverified without leaking details", async () => {
  rows[0].operatingPolicy = { private: "unpublished operating values" } as unknown as ReturnType<typeof policy>;
  let value = (await read()).merchants[0].operating; assert.equal(value.status, "UNKNOWN"); assert.equal(value.canRequestNewOrder, false);
  unreadable = true; value = (await read()).merchants[0].operating; assert.equal(value.status, "UNKNOWN"); assert.equal(value.canRequestNewOrder, false);
  unreadable = false; rows[0].operatingPolicy = policy(); process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED = "TRUE";
  value = (await read()).merchants[0].operating; assert.equal(value.status, "UNKNOWN"); assert.equal(value.canRequestNewOrder, false);
  assert.doesNotMatch(JSON.stringify(value), /private|TRUE|unpublished/);
});

test("both proposal storefronts remain browsable with unchanged inventory and no capacity query", async () => {
  rows = [vendor("vendor_freshstop_umkomaas", { proposalOnly: true }), vendor("vendor_foodlovers_proposal", { proposalOnly: true })];
  const body = await read(); assert.deepEqual(body.merchants.map((m: { businessName: string }) => m.businessName), ["FreshStop", "Food Lover's Market"]);
  assert.equal(queries.length, 0);
  for (const merchant of body.merchants) { assert.equal(merchant.proposalOnly, true); assert.equal(merchant.products.length, 1); assert.equal(merchant.operating.canRequestNewOrder, false); assert.equal(merchant.operating.status, "UNKNOWN"); }
});
