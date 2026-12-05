import assert from "node:assert/strict";
import test from "node:test";

/**
 * Switching a pilot proposal store live (lib/proposal-go-live.ts).
 *
 * From that moment customers pay the store, so what must never happen: a
 * switch without the store's name typed; a switch while a readiness check
 * fails; an invented price sold; two operators switching the same store; and
 * a merchant showing an unconfirmed price to customers without saving it.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;

type Product = { id: string; vendorId: string; name: string; price: number; category: string; available: boolean; priceConfirmed: boolean };
const DOCS = ["cipc", "id", "bank"].map((kind) => ({ kind, uploadedAt: new Date("2026-10-01") }));

let vendor: { id: string; userId: string; businessName: string; proposalOnly: boolean; approvalStatus: string; pickupVerified: boolean; proposalNote: string | null; approvalNote: string | null };
let owner: { id: string; email: string; supabaseId: string | null; role: string; documents: typeof DOCS };
let products: Product[];
let writes = 0;

function reset() {
  vendor = { id: "v1", userId: "owner", businessName: "FreshStop at Astron Umkomaas", proposalOnly: true, approvalStatus: "APPROVED", pickupVerified: true, proposalNote: "Proposal", approvalNote: null };
  owner = { id: "owner", email: "owner@freshstop.test", supabaseId: null, role: "VENDOR", documents: [...DOCS] };
  products = [
    { id: "p1", vendorId: "v1", name: "1/4 Chicken", price: 39.99, category: "grocery", available: true, priceConfirmed: true },
    { id: "p2", vendorId: "v1", name: "Full Chicken", price: 149.99, category: "grocery", available: true, priceConfirmed: false },
    { id: "p3", vendorId: "v1", name: "Old item", price: 10, category: "grocery", available: false, priceConfirmed: false },
  ];
  writes = 0;
}
reset();

const matches = (p: Product, where: Record<string, unknown>): boolean =>
  Object.entries(where).every(([k, v]) => {
    if (k === "OR" && Array.isArray(v)) return v.some((entry) => matches(p, entry));
    const value = (p as Record<string, unknown>)[k];
    if (v && typeof v === "object" && Array.isArray((v as { in?: unknown[] }).in)) return (v as { in: unknown[] }).in.includes(value);
    return value === v;
  });

const db = {
  vendor: {
    findUnique: async ({ where }: { where: { id?: string; userId?: string } }) => {
      if ((where.id && where.id !== vendor.id) || (where.userId && where.userId !== vendor.userId)) return null;
      return { ...vendor, services: ["GROCERY"], user: { email: owner.email, supabaseId: owner.supabaseId, documents: owner.documents } };
    },
    updateMany: async ({ where, data }: { where: { id: string; proposalOnly?: boolean }; data: Record<string, unknown> }) => {
      if (where.id !== vendor.id || (where.proposalOnly !== undefined && vendor.proposalOnly !== where.proposalOnly)) return { count: 0 };
      writes++; Object.assign(vendor, data); return { count: 1 };
    },
  },
  product: {
    count: async ({ where }: { where: Record<string, unknown> }) => products.filter((p) => matches(p, where)).length,
    findFirst: async ({ where }: { where: { id: string; vendorId: string } }) => products.find((p) => p.id === where.id && p.vendorId === where.vendorId) ?? null,
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const rows = products.filter((p) => matches(p, where));
      if (rows.length) writes++;
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
  },
  user: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      where.id === owner.id ? { ...owner, name: "Owner", phone: "+27820000000" }
        : where.id === "admin" ? { id: "admin", email: "ops@nowww.test", name: "Ops", phone: null, role: "ADMIN", supabaseId: null }
          : null,
  },
};
Object.assign(globalThis, { prisma: { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) } });

const { goLiveChecks, switchProposalLive } = await import("../lib/proposal-go-live");
const products_api = await import("../app/api/vendors/products/route");
const go_live_api = await import("../app/api/admin/go-live/route");
const confirm_api = await import("../app/api/vendors/products/confirm/route");

const snapshot = (over: Record<string, unknown> = {}) => ({
  businessName: "S", proposalOnly: true, approvalStatus: "APPROVED", pickupVerified: true,
  owner: { email: "owner@shop.test", supabaseId: "sb-1", documents: DOCS }, confirmedAvailable: 3, unconfirmedAvailable: 0, ...over,
});
const failing = (s: ReturnType<typeof snapshot>, supabase = true) => goLiveChecks(s as never, supabase).filter((c) => !c.ok).map((c) => c.id);

test("every readiness check fails on its own fault, and all pass together", () => {
  assert.deepEqual(failing(snapshot()), []);
  assert.deepEqual(failing(snapshot({ owner: { email: "x@proposal.nowww.invalid", supabaseId: null, documents: DOCS } })), ["owner"]);
  assert.deepEqual(failing(snapshot({ owner: { email: "owner@shop.test", supabaseId: null, documents: DOCS } })), ["owner"], "an owner who never finished signing up passed");
  assert.deepEqual(failing(snapshot({ owner: { email: "owner@shop.test", supabaseId: null, documents: DOCS } }), false), [], "without Supabase there is no sign-up to finish");
  assert.deepEqual(failing(snapshot({ owner: { email: "owner@shop.test", supabaseId: "sb", documents: DOCS.slice(0, 2) } })), ["documents"]);
  assert.deepEqual(failing(snapshot({ pickupVerified: false })), ["pickup"]);
  assert.deepEqual(failing(snapshot({ confirmedAvailable: 0, unconfirmedAvailable: 9 })), ["prices"], "a store with only invented prices could go live");
  assert.deepEqual(failing(snapshot({ approvalStatus: "SUSPENDED" })), ["standing"]);
  assert.deepEqual(failing(snapshot({ proposalOnly: false })), ["proposal"]);
});

test("nothing is written unless the store's name is typed exactly", async () => {
  reset();
  for (const typed of ["", "freshstop at astron umkomaas", "FreshStop", "yes"]) {
    const result = await switchProposalLive({ vendorId: "v1", typedName: typed, operator: "op@nowww.test" });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 400);
  }
  assert.equal(writes, 0);
  assert.equal(vendor.proposalOnly, true);
});

test("a failing check refuses the switch, names every check, and writes nothing", async () => {
  reset();
  vendor.pickupVerified = false;
  owner.email = "owner@proposal.nowww.invalid";
  const result = await switchProposalLive({ vendorId: "v1", typedName: vendor.businessName, operator: "op@nowww.test" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.status, 409);
    assert.deepEqual(result.checks!.filter((c) => !c.ok).map((c) => c.id).sort(), ["owner", "pickup"]);
  }
  assert.equal(writes, 0);
  assert.equal(vendor.proposalOnly, true);
});

test("going live switches the store and hides every price the owner never confirmed", async () => {
  reset();
  const result = await switchProposalLive({ vendorId: "v1", typedName: "FreshStop at Astron Umkomaas", operator: "op@nowww.test" });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.hidden, 1);
  assert.equal(vendor.proposalOnly, false);
  assert.equal(vendor.proposalNote, null);
  assert.match(vendor.approvalNote ?? "", /^LIVE: switched from pilot proposal by op@nowww\.test/);
  assert.equal(products.find((p) => p.id === "p1")!.available, true, "a confirmed price was hidden");
  assert.equal(products.find((p) => p.id === "p2")!.available, false, "an invented price stayed on sale");
});

test("two operators pressing at once switch it once", async () => {
  reset();
  const first = await switchProposalLive({ vendorId: "v1", typedName: vendor.businessName, operator: "a@nowww.test" });
  assert.equal(first.ok, true);
  // The second operator's page still showed a proposal; the store is live now.
  vendor.proposalOnly = true; // as their snapshot saw it
  const before = writes;
  const flip = db.vendor.updateMany;
  db.vendor.updateMany = async () => ({ count: 0 }); // the row changed under them
  const second = await switchProposalLive({ vendorId: "v1", typedName: vendor.businessName, operator: "b@nowww.test" });
  db.vendor.updateMany = flip;
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.status, 409);
  assert.equal(writes, before, "products were hidden a second time");
});

const patch = (body: unknown) => new Request("https://nowww.invalid/api/vendors/products", {
  method: "PATCH", headers: { "content-type": "application/json", "x-nowww-user-id": "owner" }, body: JSON.stringify(body),
});

test("saving an edited shelf price creates a hidden draft, not a sale offer", async () => {
  reset();
  vendor.proposalOnly = false;
  products[1].available = false;
  const refused = await products_api.PATCH(patch({ id: "p2", available: true }));
  assert.equal(refused.status, 409, "an invented price was shown to paying customers");
  assert.equal(products[1].available, false);
  assert.equal(products[1].priceConfirmed, false);

  const saved = await products_api.PATCH(patch({ id: "p2", price: 139.99, available: true }));
  assert.equal(saved.status, 200);
  assert.equal(products[1].priceConfirmed, false);
  assert.equal(products[1].available, false);
  assert.equal(products[1].price, 139.99);
  assert.equal((await confirmChecked("owner", [{ id: "p2", name: "Full Chicken", price: 139.99 }])).status, 200);
  assert.equal(products[1].priceConfirmed, true);
  assert.equal(products[1].available, true);
});

test("hiding a product, or editing words alone, never confirms a price", async () => {
  reset();
  vendor.proposalOnly = false;
  assert.equal((await products_api.PATCH(patch({ id: "p2", available: false }))).status, 200);
  assert.equal((await products_api.PATCH(patch({ id: "p2", description: "Whole bird" }))).status, 200);
  assert.equal(products[1].priceConfirmed, false);
});

test("only an operator can check or switch a store live, never its owner", async () => {
  reset();
  // Close the local demo's open admin, as production is closed.
  process.env.ADMIN_REQUIRE_AUTH = "true";
  try {
    const as = (user: string, method: "GET" | "POST") => new Request(
      "https://nowww.invalid/api/admin/go-live" + (method === "GET" ? "?vendorId=v1" : ""),
      {
        method, headers: { "content-type": "application/json", "x-nowww-user-id": user },
        body: method === "POST" ? JSON.stringify({ vendorId: "v1", confirmName: vendor.businessName }) : undefined,
      },
    );
    for (const method of ["GET", "POST"] as const) {
      const res = await go_live_api[method](as("owner", method));
      assert.ok(res.status === 401 || res.status === 403, `the owner was let ${method} go-live (${res.status})`);
    }
    assert.equal(writes, 0);
    assert.equal(vendor.proposalOnly, true);
    // An operator gets past the guard to the readiness checks.
    assert.equal((await go_live_api.GET(as("admin", "GET"))).status, 200);
  } finally {
    delete process.env.ADMIN_REQUIRE_AUTH;
  }
});

const confirmAs = (user: string, ids: unknown) => confirm_api.POST(new Request("https://nowww.invalid/api/vendors/products/confirm", {
  method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": user }, body: JSON.stringify({ ids }),
}));

const confirmChecked = (user: string, items: unknown, stockVerified = true) => confirm_api.POST(new Request("https://nowww.invalid/api/vendors/products/confirm", {
  method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": user }, body: JSON.stringify({ items, stockVerified }),
}));

test("the owner confirms checked prices in one go, and only their own unconfirmed ones change", async () => {
  reset();
  vendor.proposalOnly = false;
  products[1].available = false; // hidden when the store went live
  products.push({ id: "other", vendorId: "v2", name: "Not theirs", price: 5, category: "grocery", available: false, priceConfirmed: false });
  const checked = [{ id: "p1", name: "1/4 Chicken", price: 39.99 }, { id: "p2", name: "Full Chicken", price: 149.99 }, { id: "other", name: "Not theirs", price: 5 }];
  assert.equal((await confirmAs("owner", ["p2"])).status, 400, "IDs alone cannot attest shelf state");
  assert.equal((await confirmChecked("owner", checked, false)).status, 400, "stock consent is required");
  const res = await confirmChecked("owner", checked);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).confirmed, 1, "only p2 was theirs and still unconfirmed");
  assert.deepEqual(
    products.map((p) => [p.id, p.priceConfirmed, p.available]),
    [["p1", true, true], ["p2", true, true], ["p3", false, false], ["other", false, false]],
  );
});

test("confirming prices needs the store's owner and a list", async () => {
  reset();
  // An operator has no store of their own, so there is nothing of theirs to confirm.
  assert.equal((await confirmAs("admin", ["p2"])).status, 404);
  assert.equal((await confirmAs("nobody", ["p2"])).status, 401);
  assert.equal((await confirmAs("owner", [])).status, 400);
  assert.equal((await confirmAs("owner", "p2")).status, 400);
  assert.equal(products[1].priceConfirmed, false);
});

test("confirm only the displayed amount when a shelf price changes during review", async () => {
  reset();
  const post = (items: unknown) => confirmChecked("owner", items);
  const res = await post([{ id: "p2", name: "Full Chicken", price: 139.99 }, { id: "p3", name: "Old item", price: 10 }]);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).confirmed, 1);
  assert.equal(products[1].priceConfirmed, false);
  assert.equal(products[2].priceConfirmed, true);
  assert.equal((await post([{ id: "p2" }])).status, 400);
  assert.equal((await post([{ id: "p2", name: "Old name", price: 149.99 }])).status, 409);
  assert.equal(products[1].priceConfirmed, false);
});
