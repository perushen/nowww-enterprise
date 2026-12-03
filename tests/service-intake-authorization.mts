import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true", ADMIN_REQUIRE_AUTH: "true" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ADMIN_EMAILS"]) delete process.env[key];
const scopes = ["GLOBAL", "RIDE", "PARCEL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] as const;
let rows: Array<{ scope: string; accepting: boolean; revision: number }>;
let decisions: Array<{ id: string; scope: string; actorId: string; reason: string; revision: number; previousAccepting: boolean; accepting: boolean; at: Date }>;
let writes = 0, transactions = 0, reads = 0, readFailure = false, lockFailure = false;
const secretError = "synthetic private token=TEST_PRIVATE_VALUE host=internal.example.invalid:5432 ServiceIntakeControl missing";
const fake = {
  user: { findUnique: async ({ where }: { where: { id?: string; email?: string } }) => ["operator", "customer", "merchant", "driver"].includes(where.id ?? "") ? { id: where.id, email: `${where.id}@example.invalid`, role: ({ operator: "ADMIN", customer: "USER", merchant: "VENDOR", driver: "DRIVER" } as Record<string,string>)[where.id!], name: "Synthetic role", phone: "private-phone" } : null },
  serviceIntakeControl: {
    findMany: async ({ select }: { select: object }) => { reads++; assert.deepEqual(select, { scope: true, accepting: true, revision: true }); if (readFailure) throw new Error(secretError); return rows.map(row => ({ ...row })); },
    findUnique: async ({ where }: { where: { scope: string } }) => { const row = rows.find(row => row.scope === where.scope); return row ? { ...row } : null; },
    updateMany: async ({ where, data }: { where: { scope: string; revision: number }; data: { accepting: boolean } }) => { const row = rows.find(row => row.scope === where.scope && row.revision === where.revision); if (!row) return { count: 0 }; writes++; row.accepting = data.accepting; row.revision++; return { count: 1 }; },
  },
  serviceIntakeDecision: { findFirst: async ({ where }: { where: { scope: string; revision: number } }) => decisions.find(row => row.scope === where.scope && row.revision === where.revision) ?? null, create: async ({ data }: { data: Omit<(typeof decisions)[number], "id" | "at"> }) => { writes++; const row = { ...data, id: `decision-${data.scope}-${data.revision}`, at: new Date() }; decisions.push(row); return row; } },
  $queryRaw: async (query: TemplateStringsArray) => { if (query.join("").includes("ServiceIntakeControl") && lockFailure) throw new Error(secretError); return [{ count: 1, windowEnd: new Date(Date.now() + 60000) }]; },
  $transaction: async <T,>(work: (tx: unknown) => Promise<T>) => { transactions++; return work(fake); },
};
Object.assign(globalThis, { prisma: fake });
const route = await import("../app/api/admin/service-intake/route");
const store = await import("../lib/service-intake-store");
const mutation = { scope: "RIDE", accepting: false, expectedRevision: 0, reason: "Pause while staffing is checked" };
function request(actor?: string, body?: unknown, extra: HeadersInit = {}) { return new Request("http://localhost/api/admin/service-intake", { method: body === undefined ? "GET" : "PATCH", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
beforeEach(() => { rows = scopes.map(scope => ({ scope, accepting: true, revision: 0 })); decisions = []; writes = 0; transactions = 0; reads = 0; readFailure = false; lockFailure = false; process.env.ADMIN_REQUIRE_AUTH = "true"; delete process.env.VERCEL_ENV; });
test("customer, merchant, General and absent identities cannot read private intake or submit decisions", async () => {
  for (const actor of [undefined, "customer", "merchant", "driver"]) for (const response of [await route.GET(request(actor)), await route.PATCH(request(actor, mutation))]) { assert.ok([401, 403].includes(response.status)); assert.equal(response.headers.get("cache-control"), "no-store"); }
  assert.equal(reads, 0); assert.equal(writes, 0); assert.equal(transactions, 0);
});
test("operator reads only bounded controls and the matching private decision, without unrelated account data", async () => {
  const response = await route.GET(request("operator")); assert.equal(response.status, 200); const data = await response.json(); assert.equal(data.controls.length, 5); assert.equal(response.headers.get("cache-control"), "no-store"); assert.ok(data.controls.every((row: { reviewStatus: string; latestDecision: unknown }) => row.reviewStatus === "UNREVIEWED" && row.latestDecision === null)); assert.doesNotMatch(JSON.stringify(data), /private-phone|example.invalid/);
});
test("a decision uses the verified actor and creates a matching revision/audit rather than accepting actor fields", async () => {
  const response = await route.PATCH(request("operator", mutation)); assert.equal(response.status, 200); const data = await response.json(); const row = data.controls.find((row: { scope: string }) => row.scope === "RIDE"); assert.equal(row.accepting, false); assert.equal(row.revision, 1); assert.equal(row.latestDecision.actorId, "operator"); assert.equal(row.latestDecision.reason, mutation.reason); assert.equal(writes, 2); assert.equal(decisions.length, 1);
});
test("forged authority fields, malformed revisions, unsupported scopes and short reasons fail before writes", async () => {
  for (const extra of [{ actorId: "forged" }, { approved: true }, { scope: "FORGED" }, { expectedRevision: "0" }, { expectedRevision: -1 }, { accepting: "false" }, { reason: "short" }]) assert.equal((await route.PATCH(request("operator", { ...mutation, ...extra }))).status, 400);
  assert.equal(writes, 0); assert.equal(transactions, 0);
});
test("stale revision returns conflict without a second write or audit", async () => {
  assert.equal((await route.PATCH(request("operator", mutation))).status, 200); const response = await route.PATCH(request("operator", mutation)); assert.equal(response.status, 409); assert.equal(writes, 2); assert.equal(decisions.length, 1);
});
test("public local-demo operator page access cannot create an unidentified actor", async () => {
  delete process.env.ADMIN_REQUIRE_AUTH; assert.equal((await route.GET(request())).status, 403); assert.equal((await route.PATCH(request(undefined, mutation))).status, 403); assert.equal(reads, 0); assert.equal(writes, 0); assert.equal(transactions, 0);
});
test("hosted requests cannot use local demo headers to access or mutate private controls", async () => {
  process.env.VERCEL_ENV = "preview"; assert.equal((await route.GET(request("operator"))).status, 401); assert.equal((await route.PATCH(request("operator", mutation))).status, 401); assert.equal(reads, 0); assert.equal(writes, 0);
});
test("declared and streamed oversized decisions are rejected before a transaction", async () => {
  assert.equal((await route.PATCH(request("operator", mutation, { "content-length": "16385" }))).status, 413);
  assert.equal((await route.PATCH(request("operator", { ...mutation, reason: "x".repeat(17000) }))).status, 413); assert.equal(transactions, 0); assert.equal(writes, 0);
});
test("read, lock and operator-route database failures return generic503 without token/host/schema disclosure", async () => {
  readFailure = true;
  for (const operation of [() => store.assertServiceIntake(["RIDE"]), () => store.readServiceIntakeSnapshot()]) await assert.rejects(operation(), error => error instanceof store.ServiceIntakeError && error.status === 503 && !/TEST_PRIVATE|internal.example|ServiceIntakeControl/.test(error.message));
  const response = await route.GET(request("operator")); assert.equal(response.status, 503); assert.equal(response.headers.get("cache-control"), "no-store"); assert.doesNotMatch(await response.text(), /TEST_PRIVATE|internal.example|ServiceIntakeControl/);
  readFailure = false; lockFailure = true; await assert.rejects(() => store.lockServiceIntake(["RIDE"], fake as never), error => error instanceof store.ServiceIntakeError && error.status === 503 && !/TEST_PRIVATE|internal.example/.test(error.message));
  const changed = await route.PATCH(request("operator", mutation)); assert.equal(changed.status, 503); assert.doesNotMatch(await changed.text(), /TEST_PRIVATE|internal.example|ServiceIntakeControl/); assert.equal(writes, 0);
});
test("inconsistent persisted reviewed state fails closed instead of inventing an audit", async () => {
  rows[1].revision = 1;
  const response = await route.GET(request("operator")); assert.equal(response.status, 503); assert.equal(decisions.length, 0); assert.equal(writes, 0);
});
