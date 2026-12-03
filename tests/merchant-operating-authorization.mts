import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true", NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED: "true" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const users = [ { id: "merchant-owner", role: "VENDOR" }, { id: "customer", role: "USER" }, { id: "operator", role: "ADMIN" }, { id: "general", role: "DRIVER" } ];
let transactions = 0, vendorReads: unknown[] = [], mutationWrites = 0;
const policy = { version: 1, timeZone: "Africa/Johannesburg", weekly: Object.fromEntries(Array.from({ length: 7 }, (_, n) => [String(n), [{ open: "00:00", close: "24:00" }]])), overrides: {}, maxActiveOrders: 2, maxOrderCents: 10000 };
const vendor = { id: "own-store", userId: "merchant-owner", businessName: "Synthetic own store", acceptingOrders: true, operatingPolicy: policy, operatingRevision: 3, approvalStatus: "APPROVED", proposalOnly: false, services: ["GROCERY"] };
const fake = {
  user: { findUnique: async ({ where }: { where: { id?: string; email?: string } }) => { const user = users.find(x => x.id === where.id); return user ? { ...user, email: `${user.id}@example.invalid`, name: "Synthetic authorization actor", phone: "synthetic-phone" } : null; } },
  vendor: { findUnique: async (query: { where: { id?: string; userId?: string } }) => { vendorReads.push(query); return query.where.id === vendor.id || query.where.userId === vendor.userId ? { ...vendor } : null; }, findMany: async () => [], updateMany: async () => { mutationWrites++; return { count: 1 }; } },
  booking: { count: async () => 0 },
  merchantOperatingAudit: { create: async () => { mutationWrites++; return {}; } },
  $queryRaw: async () => [{ count: 1, windowEnd: new Date(Date.now() + 60000) }],
  $transaction: async <T,>(work: (tx: unknown) => Promise<T>): Promise<T> => { transactions++; return work(fake); },
};
Object.assign(globalThis, { prisma: fake });
const merchant = await import("../app/api/vendors/operations/route");
const admin = await import("../app/api/admin/merchant-operations/route");
const request = (path: string, actor?: string, body?: object) => new Request(`http://localhost${path}`, { method: body ? "PATCH" : "GET", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const body = { expectedRevision: 3, reason: "Pause for synthetic safety review", acceptingOrders: false };
beforeEach(() => { transactions = 0; vendorReads = []; mutationWrites = 0; process.env.ADMIN_REQUIRE_AUTH = "true"; });

test("merchant operations requires an authenticated merchant and never authorizes customer or General roles", async () => {
  for (const actor of [undefined, "customer", "general"]) {
    const response = await merchant.GET(request("/api/vendors/operations", actor)); assert.equal(response.status, actor ? 403 : 401);
    const changed = await merchant.PATCH(request("/api/vendors/operations", actor, body)); assert.equal(changed.status, actor ? 403 : 401);
  }
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0); assert.deepEqual(vendorReads, []);
});
test("merchant lookup is scoped to resolved account, even if a different tenant is in the query", async () => {
  const response = await merchant.GET(request("/api/vendors/operations?vendorId=other-private-store", "merchant-owner")); assert.equal(response.status, 200);
  assert.doesNotMatch(JSON.stringify(await response.json()), /other-private-store|synthetic-phone|example.invalid/);
  assert.ok(vendorReads.some(x => JSON.stringify(x).includes('"userId":"merchant-owner"')));
  assert.equal(response.headers.get("cache-control"), "no-store");
});
test("merchant cannot submit policy approval, another tenant, role or revision mutation fields", async () => {
  for (const extra of [{ policy }, { vendorId: "other-store" }, { approvalStatus: "APPROVED" }, { operatingRevision: 900 }, { actorRole: "ADMIN" }, { actorId: "operator" }]) assert.equal((await merchant.PATCH(request("/api/vendors/operations", "merchant-owner", { ...body, ...extra }))).status, 400);
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0);
});
test("reason, expected revision and accepting-orders type are enforced before any mutation", async () => {
  for (const invalid of [{ ...body, reason: "short" }, { ...body, expectedRevision: -1 }, { ...body, expectedRevision: 1.5 }, { ...body, acceptingOrders: "false" }, { reason: body.reason, acceptingOrders: false }, { ...body, reason: "x".repeat(1001) }]) assert.equal((await merchant.PATCH(request("/api/vendors/operations", "merchant-owner", invalid))).status, 400);
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0);
});
test("administrator policy routes deny merchant/customer/General identities", async () => {
  for (const actor of [undefined, "merchant-owner", "customer", "general"]) {
    const response = await admin.GET(request("/api/admin/merchant-operations?vendorId=own-store", actor)); assert.ok([401, 403].includes(response.status));
    const changed = await admin.PATCH(request("/api/admin/merchant-operations", actor, { ...body, vendorId: "own-store" })); assert.ok([401, 403].includes(changed.status));
  }
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0);
});
test("public local-demo admin access cannot create an unidentified financial or policy actor", async () => {
  delete process.env.ADMIN_REQUIRE_AUTH;
  const response = await admin.PATCH(request("/api/admin/merchant-operations", undefined, { ...body, vendorId: "own-store", policy })); assert.ok([401, 403].includes(response.status));
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0);
});
test("operator decisions reject missing reasons, stale-shape revisions, extra fields and invalid policies", async () => {
  for (const invalid of [{ ...body, vendorId: "own-store", reason: "" }, { ...body, vendorId: "own-store", expectedRevision: "3" }, { ...body, vendorId: "own-store", approvedById: "forged" }, { ...body, vendorId: "own-store", policy: { ...policy, weekly: { "1": [] } } }, { ...body, vendorId: "own-store", policy: { ...policy, maxActiveOrders: 0 } }]) assert.equal((await admin.PATCH(request("/api/admin/merchant-operations", "operator", invalid))).status, 400);
  assert.equal(transactions, 0); assert.equal(mutationWrites, 0);
});

test("configured policy enforcement recognizes only the exact supported flag values", async () => {
  const { merchantOperatingPolicyRequired, MerchantOperatingError } = await import("../lib/merchant-operating-store");
  const previous = process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED;
  try {
    delete process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED; assert.equal(merchantOperatingPolicyRequired(), false);
    for (const value of ["", "false", "true"]) { process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED = value; assert.equal(merchantOperatingPolicyRequired(), value === "true"); }
    for (const value of ["TRUE", " true", "false ", "typo"]) { process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED = value; assert.throws(merchantOperatingPolicyRequired, error => error instanceof MerchantOperatingError && error.status === 503); }
  } finally { if (previous === undefined) delete process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED; else process.env.NOWWW_MERCHANT_OPERATING_POLICY_REQUIRED = previous; }
});
test("a hosted deployment cannot use local demo identity headers for policy mutation", async () => {
  process.env.VERCEL_ENV = "preview";
  try {
    assert.equal((await merchant.PATCH(request("/api/vendors/operations", "merchant-owner", body))).status, 401);
    assert.equal((await admin.PATCH(request("/api/admin/merchant-operations", "operator", { ...body, vendorId: "own-store" }))).status, 401);
    assert.equal(mutationWrites, 0);
  } finally { delete process.env.VERCEL_ENV; }
});
