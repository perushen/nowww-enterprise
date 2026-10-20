import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", NOWWW_PILOT_MERCHANT_SCOPE: "all", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "false" });
type Control = { scope: string; accepting: boolean; revision: number; actorId?: string; reason?: string };
let controls: unknown[];
let queries: unknown[];
let failed = false;
let merchantCount = 1;
const merchant = (id: string) => ({ id, businessName: "Controlled Market", services: ["GROCERY"], proposalOnly: false, featured: false, logoUrl: null, logoOnDark: false,
  acceptingOrders: true, operatingPolicy: null, operatingRevision: 0, user: { address: { city: "Controlled Town" } }, _count: { products: 1 },
  products: [{ id: `${id}-rice`, name: "Controlled rice", price: 20, category: "GROCERY", priceConfirmed: true }] });
Object.assign(globalThis, { prisma: {
  vendor: { findMany: async () => Array.from({ length: merchantCount }, (_, i) => merchant(`controlled-${i}`)) },
  booking: { groupBy: async () => [] },
  serviceIntakeControl: { findMany: async (query: unknown) => { queries.push(query); if (failed) throw new Error("token_control_private internal-db.private ServiceIntakeDecision actor_private"); return controls; } },
} });
const { GET } = await import("../app/api/vendors/catalog/route");
async function read() {
  const response = await GET(new Request("https://nowww.example/api/vendors/catalog?service=GROCERY"));
  assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const body = await response.json(); assert.equal(body.merchants.length, merchantCount); assert.equal(body.merchants[0].products.length, 1); return body;
}
function pause(scope: string) { (controls.find(value => (value as Control).scope === scope) as Control).accepting = false; }
beforeEach(() => { controls = ["GLOBAL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"].map(scope => ({ scope, accepting: true, revision: 0, actorId: "actor_private", reason: "token_control_private" })); queries = []; failed = false; merchantCount = 1; });

test("public intake projection has only timestamp and fulfillment states, never operator decisions", async () => {
  const body = await read(); assert.deepEqual(Object.keys(body.serviceIntake).sort(), ["checkedAt", "collection", "delivery"]);
  assert.equal(body.serviceIntake.collection, "OPEN"); assert.equal(body.serviceIntake.delivery, "OPEN"); assert.ok(Number.isFinite(Date.parse(body.serviceIntake.checkedAt)));
  assert.doesNotMatch(JSON.stringify(body), /actor_private|token_control_private|ServiceIntakeDecision|revision|reviewStatus|latestDecision/);
  assert.deepEqual(queries, [{ where: { scope: { in: ["GLOBAL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] } }, select: { scope: true, accepting: true, revision: true } }]);
});
test("global pause folds into both public fulfillment states while browsing remains available", async () => {
  pause("GLOBAL"); const body = await read(); assert.equal(body.serviceIntake.delivery, "PAUSED"); assert.equal(body.serviceIntake.collection, "PAUSED");
  assert.equal(body.merchants[0].operating.canRequestNewOrder, true, "Merchant policy stays a separate fact from platform intake");
});
test("delivery pause leaves collection intake independent", async () => {
  pause("MERCHANT_DELIVERY"); const body = await read(); assert.equal(body.serviceIntake.delivery, "PAUSED"); assert.equal(body.serviceIntake.collection, "OPEN");
});
test("collection pause leaves delivery intake independent", async () => {
  pause("MERCHANT_COLLECTION"); const body = await read(); assert.equal(body.serviceIntake.delivery, "OPEN"); assert.equal(body.serviceIntake.collection, "PAUSED");
});
test("individual accepting switches cannot override global pause", async () => {
  pause("GLOBAL"); for (const row of controls as Control[]) if (row.scope !== "GLOBAL") { row.accepting = true; row.revision = 100; }
  const body = await read(); assert.equal(body.serviceIntake.delivery, "PAUSED"); assert.equal(body.serviceIntake.collection, "PAUSED");
});
test("missing global control makes both states unknown without hiding the catalogue", async () => {
  controls = controls.filter(row => (row as Control).scope !== "GLOBAL"); const body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "UNKNOWN");
});
test("missing service state is isolated; a malformed row makes the intake read untrusted", async () => {
  controls = controls.filter(row => (row as Control).scope !== "MERCHANT_DELIVERY"); let body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "OPEN");
  controls.push({ scope: "MERCHANT_DELIVERY", accepting: "true", revision: 0 }); body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "UNKNOWN");
});
test("duplicate requested control rows fail closed instead of selecting a convenient truth", async () => {
  controls.push({ scope: "MERCHANT_DELIVERY", accepting: true, revision: 0 }); const body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "OPEN");
});
test("control read failures are generic unknown facts and do not disclose database details", async () => {
  failed = true; const body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "UNKNOWN");
  assert.doesNotMatch(JSON.stringify(body), /token_control_private|internal-db|actor_private|ServiceIntakeDecision/);
});
test("sixty merchants share a single bounded intake query on each uncached read", async () => {
  merchantCount = 60; await read(); assert.equal(queries.length, 1); pause("GLOBAL"); const body = await read(); assert.equal(queries.length, 2); assert.equal(body.serviceIntake.delivery, "PAUSED");
});

test("an extraneous null in a malformed intake result fails closed without crashing discovery", async () => {
  controls.push(null); const body = await read(); assert.equal(body.serviceIntake.delivery, "UNKNOWN"); assert.equal(body.serviceIntake.collection, "UNKNOWN");
});
