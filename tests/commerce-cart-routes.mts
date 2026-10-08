import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.VERCEL_ENV;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
let fail = false;
const rows = new Map<string, Record<string, unknown>>();
Object.assign(globalThis, { prisma: {
  user: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, name: "Fixture", role: "USER", email: where.id + "@example.invalid", phone: "" }) },
  commerceCart: {
    upsert: async ({ where }: { where: { userId: string } }) => { if (fail) throw new Error("postgres://secret@private.invalid"); if (!rows.has(where.userId)) rows.set(where.userId, { userId: where.userId, version: 0, items: [], constraints: {}, sourceHash: null, committedCents: 0 }); return structuredClone(rows.get(where.userId)); },
    updateMany: async ({ where, data }: { where: { userId: string; version: number }; data: Record<string, unknown> }) => { const row = rows.get(where.userId)!; if (row.version !== where.version) return { count: 0 }; Object.assign(row, data, { version: where.version + 1 }); return { count: 1 }; },
  },
  product: { findMany: async () => [] },
} });
const { GET, PUT } = await import("../app/api/agent/cart/route");
const req = (owner?: string, body?: object) => new Request("http://localhost/api/agent/cart", { method: body ? "PUT" : "GET", headers: { ...(owner ? { "x-nowww-user-id": owner } : {}), "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

test("cart ownership is resolved from authentication, never from a submitted user ID", async () => {
  assert.equal((await GET(req())).status, 401);
  assert.equal((await PUT(req(undefined, { version: 0, items: [] }))).status, 401);
  const own = await GET(req("a")); assert.equal((await own.json()).cart.userId, "a");
  const mass = await PUT(req("a", { version: 0, items: [], userId: "b" })); assert.equal(mass.status, 400);
  assert.equal(rows.has("b"), false);
  assert.equal((await PUT(req("a", { version: 0, items: [] }))).status, 200);
  assert.equal((await PUT(req("a", { version: 0, items: [] }))).status, 409);
  assert.equal((await GET(req("b"))).status, 200);
  assert.equal(rows.get("b")!.version, 0);
});
test("cart infrastructure failures are redacted and malformed reset flags are rejected", async () => {
  assert.equal((await PUT(req("a", { version: 1, items: [], reset: "yes" }))).status, 400);
  fail = true;
  const response = await GET(req("a")); assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /secret|private.invalid|postgres/);
  fail = false;
});
