import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Query = { where: { vendorId: string; status?: unknown; createdAt?: unknown; paymentStatus?: string }; take?: number };
const merchant = { id: "store", services: ["BEAUTY"], _count: { products: 5 } };
const queries: Query[] = [];
const oldActive = { id: "old", type: "GROCERY", status: "IN_PROGRESS", paymentStatus: "PAID", total: 50 };
Object.assign(globalThis, { prisma: {
  user: { findUnique: async ({where}: {where: {id: string}}) => where.id === "merchant" ? {id: "merchant", role: "VENDOR"} : where.id === "customer" ? {id: "customer", role: "USER"} : null },
  vendor: { findUnique: async ({where}: {where: {userId: string}}) => { assert.equal(where.userId, "merchant"); return merchant; } },
  booking: {
    findMany: async (q: Query) => { queries.push(q); return q.where.status ? [oldActive] : [oldActive, {id: "recent", total: 10}]; },
    count: async (q: Query) => { queries.push(q); return 87; },
    aggregate: async (q: Query) => { queries.push(q); return {_sum: {total: 4567.89}}; },
  },
}});
const {GET} = await import("../app/api/vendors/me/route");
const request = (actor?: string) => new Request("https://nowww.invalid/api/vendors/me", {headers: actor ? {"x-nowww-user-id": actor} : {}});

test("merchant dashboard rejects anonymous and customer identities before reading store data", async () => {
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request("customer"))).status, 403);
  assert.equal(queries.length, 0);
});
test("merchant metrics cover the complete week while active orders survive age and service changes", async () => {
  const response = await GET(request("merchant"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.metrics.weekDemand, 87, "not the capped display list");
  assert.equal(data.metrics.weekGmvPaid, 4567.89);
  assert.deepEqual(data.recentDemand.map((row: {id: string}) => row.id), ["old", "recent"]);
  assert.ok(queries.every(q => q.where.vendorId === "store"), "all queries must be tenant scoped");
  const active = queries.find(q => q.where.status)!;
  assert.equal(active.where.createdAt, undefined, "old unresolved orders remain actionable");
  assert.equal("type" in active.where, false, "changed store services must not hide accepted orders");
  const aggregate = queries.find(q => q.where.paymentStatus)!;
  assert.equal(aggregate.where.paymentStatus, "PAID");
  assert.equal(aggregate.take, undefined, "weekly totals must not be page limited");
});
