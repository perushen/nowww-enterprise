import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
for (const key of ["VERCEL_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) delete process.env[key];
const product = { id: "own", vendorId: "store", stockRemaining: null as number | null, variantLabel: null as string | null };
let writes = 0;
Object.assign(globalThis, { prisma: {
  user: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, role: where.id === "merchant" ? "VENDOR" : "USER" }) },
  vendor: { findUnique: async () => ({ id: "store" }) },
  product: { updateMany: async ({ where, data }: { where: { id: string; vendorId: string }; data: object }) => {
    if (where.id !== product.id || where.vendorId !== product.vendorId) return { count: 0 };
    writes++; Object.assign(product, data); return { count: 1 };
  } },
} });
const { PATCH } = await import("../app/api/vendors/products/stock/route");
function req(body: unknown, actor = "merchant") { return new Request("https://nowww.invalid/api/vendors/products/stock", { method: "PATCH", headers: { "content-type": "application/json", ...(actor ? { "x-nowww-user-id": actor } : {}) }, body: JSON.stringify(body) }); }

test("inventory updates enforce actor and tenant ownership without changing another SKU", async () => {
  assert.equal((await PATCH(req({ productId: "own", stockRemaining: 4 }, ""))).status, 401);
  assert.equal((await PATCH(req({ productId: "own", stockRemaining: 4 }, "customer"))).status, 403);
  assert.equal((await PATCH(req({ productId: "other-store-sku", stockRemaining: 4 }))).status, 404);
  assert.equal(writes, 0);
});

test("inventory requires an explicit finite integer or merchant-managed null; unknown fields never become updates", async () => {
  for (const body of [null, [], {}, { productId: "own" }, { productId: "own", stockRemaining: "4" }, { productId: "own", stockRemaining: -1 }, { productId: "own", stockRemaining: 1.5 }, { productId: "own", stockRemaining: 1000001 }, { productId: "own", stockRemaining: 4, vendorId: "foreign" }, { productId: "own", stockRemaining: 4, price: 1 }]) {
    assert.equal((await PATCH(req(body))).status, 400);
  }
  assert.equal(writes, 0);
  const finite = await PATCH(req({ productId: "own", stockRemaining: 0, variantLabel: "  500 ml  " }));
  assert.equal(finite.status, 200); assert.equal((await finite.json()).availabilityMode, "finite");
  assert.equal(product.stockRemaining, 0); assert.equal(product.variantLabel, "500 ml");
  const managed = await PATCH(req({ productId: "own", stockRemaining: null, variantLabel: "" }));
  assert.equal(managed.status, 200); assert.equal((await managed.json()).availabilityMode, "merchant_managed");
  assert.equal(product.stockRemaining, null); assert.equal(product.variantLabel, null);
});
