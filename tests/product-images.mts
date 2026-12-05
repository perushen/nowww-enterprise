import assert from "node:assert/strict";
import test from "node:test";

/**
 * Putting a photo on a product, end to end through the routes.
 *
 * A product photo is shown to every customer, so the whole point of these
 * routes is that nothing a merchant sends becomes a URL. Every way of
 * subverting that is a test: a typed URL, somebody else's folder, another
 * product's upload, an upload that never happened, somebody else's product.
 *
 * Isolated: no database, no Supabase, no network. The storage seam stands in for
 * the bucket; the bucket's own policies are proved against a real PostgreSQL by
 * `npm run verify:rls`.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  ENTERPRISE_DEMO: "true",
  NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.invalid",
});
delete process.env.VERCEL_ENV;
// resolveIdentity reads demo headers only when Supabase is off; the URL above is
// for building public URLs, and the anon key's absence keeps auth in demo mode.
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

type Row = Record<string, unknown>;

const SHOP_SB = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const RIVAL_SB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

let users: Row[];
let vendors: Row[];
let products: Row[];
let stored: Set<string>;

function reset() {
  users = [
    { id: "shop", email: "shop@test.invalid", name: "Shop", phone: "+27821111112", role: "VENDOR", supabaseId: SHOP_SB },
    { id: "rival", email: "rival@test.invalid", name: "Rival", phone: "+27821111115", role: "VENDOR", supabaseId: RIVAL_SB },
    { id: "customer", email: "c@test.invalid", name: "Cust", phone: "+27821111113", role: "USER", supabaseId: "cccccccc-cccc-cccc-cccc-cccccccccccc" },
    { id: "ghost", email: "g@test.invalid", name: "Ghost", phone: "+27821111114", role: "VENDOR", supabaseId: null },
  ];
  vendors = [{ id: "v-shop", userId: "shop" }, { id: "v-rival", userId: "rival" }, { id: "v-ghost", userId: "ghost" }];
  products = [
    { id: "p1", vendorId: "v-shop", name: "Rice", imageUrl: null },
    { id: "p2", vendorId: "v-shop", name: "Bread", imageUrl: null },
    { id: "rp", vendorId: "v-rival", name: "Rival milk", imageUrl: null },
  ];
  stored = new Set();
  resetRateLimits();
}

/** Prisma's `vendor: { userId }` relation filter, and nothing more. */
function ownedBy(where: Row) {
  const byUser = (where.vendor as Row | undefined)?.userId;
  return products.filter((p) =>
    (where.id === undefined || p.id === where.id)
    && (where.vendorId === undefined || p.vendorId === where.vendorId)
    && (byUser === undefined || vendors.find((v) => v.id === p.vendorId)?.userId === byUser));
}

Object.assign(globalThis, {
  prisma: {
    user: {
      findUnique: async ({ where }: { where: Row }) =>
        users.find((u) => u.id === where.id || u.email === where.email) ?? null,
    },
    product: {
      findFirst: async ({ where }: { where: Row }) => ownedBy(where)[0] ?? null,
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = ownedBy(where);
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
  },
  nowwwProductImageStorage: async () => ({ exists: async (path: string) => stored.has(path) }),
});

const target = await import("../app/api/vendors/products/image/target/route");
const image = await import("../app/api/vendors/products/image/route");
const products_ = await import("../lib/product-images");
const { validateProduct } = await import("../lib/merchant-validation");
const { resetRateLimits } = await import("../lib/rate-limit");

const req = (path: string, method: string, user: string, body: unknown) =>
  new Request(`https://nowww.invalid${path}`, {
    method,
    headers: { "content-type": "application/json", ...(user ? { "x-nowww-user-id": user } : {}) },
    body: JSON.stringify(body),
  });

async function issue(user: string, productId: string, contentType = "image/webp") {
  const res = await target.POST(req("/api/vendors/products/image/target", "POST", user,
    { productId, contentType, sizeBytes: 180_000 }));
  return { status: res.status, body: await res.json() as { path?: string; error?: string } };
}
const attach = async (user: string, productId: string, path: unknown) => {
  const res = await image.POST(req("/api/vendors/products/image", "POST", user, { productId, path }));
  return { status: res.status, body: await res.json() as { imageUrl?: string; error?: string } };
};

test("a merchant uploads a photo and the product shows a URL this platform built", async () => {
  reset();
  const issued = await issue("shop", "p1");
  assert.equal(issued.status, 200, JSON.stringify(issued.body));
  assert.match(issued.body.path!, new RegExp(`^${SHOP_SB}/p1/[0-9a-f-]{36}\\.webp$`));

  stored.add(issued.body.path!);
  const done = await attach("shop", "p1", issued.body.path);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.imageUrl,
    `https://project.supabase.invalid/storage/v1/object/public/product-images/${issued.body.path}`);
  assert.equal(products.find((p) => p.id === "p1")!.imageUrl, done.body.imageUrl);
});

test("a typed URL is never accepted, by either route", async () => {
  reset();
  // The product form refuses it outright...
  assert.throws(() => validateProduct({ imageUrl: "https://tracker.invalid/pixel.gif" }, ["GROCERY"], true));
  // ...and the attach route only accepts a path of the exact issued shape.
  for (const path of [
    "https://tracker.invalid/pixel.gif",
    `${SHOP_SB}/p1/../../${RIVAL_SB}/rp/x.webp`,
    `${SHOP_SB}/p1/not-a-uuid.webp`,
    `${SHOP_SB}/p1/00000000-0000-0000-0000-000000000000.svg`,
  ]) {
    stored.add(path);
    const r = await attach("shop", "p1", path);
    assert.equal(r.status, 409, `${path} was accepted`);
  }
  assert.equal(products.find((p) => p.id === "p1")!.imageUrl, null);
});

test("an upload that never arrived is not attached", async () => {
  reset();
  const issued = await issue("shop", "p1");
  const r = await attach("shop", "p1", issued.body.path);
  assert.equal(r.status, 409);
  assert.match(r.body.error!, /did not arrive/);
});

test("one product's upload cannot be attached to another product", async () => {
  reset();
  const issued = await issue("shop", "p1");
  stored.add(issued.body.path!);
  const r = await attach("shop", "p2", issued.body.path);
  assert.equal(r.status, 409);
  assert.equal(products.find((p) => p.id === "p2")!.imageUrl, null);
});

test("nobody can put a photo on somebody else's product", async () => {
  reset();
  // No path is even issued for a product in another store.
  assert.equal((await issue("shop", "rp")).status, 404);
  // And a rival's own upload cannot be pointed at this shop's product.
  const rivals = await issue("rival", "rp");
  stored.add(rivals.body.path!);
  assert.equal((await attach("shop", "rp", rivals.body.path)).status, 404);
  assert.equal((await attach("rival", "p1", rivals.body.path)).status, 404);
  assert.equal(products.find((p) => p.id === "rp")!.imageUrl, null);
});

test("only merchants with a full account, and only photos", async () => {
  reset();
  assert.equal((await issue("", "p1")).status, 401);
  assert.equal((await issue("customer", "p1")).status, 403);
  // No Supabase identity means no folder the policy would let them write.
  assert.equal((await issue("ghost", "p1")).status, 409);
  assert.equal((await issue("shop", "p1", "image/svg+xml")).status, 400);
  assert.equal((await issue("shop", "p1", "image/heic")).status, 400);
  const tooBig = await target.POST(req("/api/vendors/products/image/target", "POST", "shop",
    { productId: "p1", contentType: "image/jpeg", sizeBytes: products_.MAX_PRODUCT_IMAGE_BYTES + 1 }));
  assert.equal(tooBig.status, 400);
});

test("a merchant can take a photo off their own product and nobody else's", async () => {
  reset();
  products.find((p) => p.id === "p1")!.imageUrl = "https://project.supabase.invalid/x";
  products.find((p) => p.id === "rp")!.imageUrl = "https://project.supabase.invalid/y";
  const own = await image.DELETE(req("/api/vendors/products/image", "DELETE", "shop", { productId: "p1" }));
  assert.equal(own.status, 200);
  assert.equal(products.find((p) => p.id === "p1")!.imageUrl, null);
  const other = await image.DELETE(req("/api/vendors/products/image", "DELETE", "shop", { productId: "rp" }));
  assert.equal(other.status, 404);
  assert.equal(products.find((p) => p.id === "rp")!.imageUrl, "https://project.supabase.invalid/y");
});

test("the path checker is exact about owner and product", () => {
  const { isOwnProductImagePath } = products_;
  const ok = `${SHOP_SB}/p1/0f8fad5b-d9cb-469f-a165-70867728950e.jpg`;
  assert.equal(isOwnProductImagePath(ok, SHOP_SB, "p1"), true);
  assert.equal(isOwnProductImagePath(ok, RIVAL_SB, "p1"), false);
  assert.equal(isOwnProductImagePath(ok, SHOP_SB, "p2"), false);
  // A prefix of the owner is not the owner.
  assert.equal(isOwnProductImagePath(ok, SHOP_SB.slice(0, 8), "p1"), false);
  assert.equal(isOwnProductImagePath(`/${ok}`, SHOP_SB, "p1"), false);
});

test("what is uploaded is the re-encoded photo, never the original file", async () => {
  // The original carries the location a phone camera writes into it. The only
  // thing that removes it is re-encoding (lib/reencode-image.ts), so the
  // component must upload that result and nothing else. A later edit that
  // uploads `file` would publish a merchant's coordinates to every customer
  // and still look like it works.
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../components/merchant/product-photo.tsx", import.meta.url), "utf8");
  assert.match(source, /const blob = await reencodeForUpload\(file\)/);
  assert.match(source, /\.upload\(target\.path, blob,/);
  assert.doesNotMatch(source, /\.upload\([^)]*\bfile\b/, "the original file is uploaded somewhere");
});
