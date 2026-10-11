import assert from "node:assert/strict";
import test from "node:test";

/**
 * Handing a pilot proposal store to its owner (lib/pilot-accounts.ts), used by
 * the operator's page and the command line alike.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

type Row = Record<string, unknown>;
let users: Row[];
let vendors: Row[];
let raceOwner: string | null = null;

function reset() {
  users = [
    { id: "placeholder", email: "kfc.umkomaas@proposal.nowww.invalid", role: "VENDOR", supabaseId: null, address: { address: "KFC, Umkomaas", lat: -30.2, lng: 30.8, city: "Umkomaas" } },
    { id: "owner", email: "thandi@kfc.test", role: "USER", supabaseId: "sb-1", address: { city: "Umkomaas", profileCompletedAt: "2026-10-01", marketing: false } },
    { id: "ops", email: "ops@nowww.test", role: "ADMIN", supabaseId: "sb-2", address: {} },
    { id: "realowner", email: "real@shop.test", role: "VENDOR", supabaseId: "sb-3", address: {} },
  ];
  vendors = [
    { id: "kfc", userId: "placeholder", businessName: "KFC Umkomaas", pickupVerified: false },
    { id: "live", userId: "realowner", businessName: "Live Shop", pickupVerified: false },
  ];
  raceOwner = null;
}
reset();

const withUser = (v: Row | undefined) => v ? { ...v, user: users.find((u) => u.id === v.userId) } : null;
const db = {
  $queryRaw: async () => [],
  user: {
    findUnique: async ({ where }: { where: Row }) => users.find((u) => u.id === where.id || u.email === where.email) ?? null,
    update: async ({ where, data }: { where: Row; data: Row }) => { const u = users.find((x) => x.id === where.id)!; Object.assign(u, data); return u; },
  },
  vendor: {
    findUnique: async ({ where }: { where: Row }) => withUser(vendors.find((v) => (where.id !== undefined && v.id === where.id) || (where.userId !== undefined && v.userId === where.userId))),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const v = vendors.find((x) => x.id === where.id && x.userId === (raceOwner ?? where.userId));
      if (!v || (raceOwner && raceOwner !== where.userId)) return { count: 0 };
      Object.assign(v, data); return { count: 1 };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => { const v = vendors.find((x) => x.id === where.id)!; Object.assign(v, data); return v; },
  },
};
Object.assign(globalThis, { prisma: { ...db, $transaction: async (fn: (tx: typeof db) => Promise<unknown>) => fn(db) } });

const { linkStoreOwner, confirmStorePickup, maskedEmail } = await import("../lib/pilot-accounts");

test("linking hands a proposal store to its owner and keeps their finished profile", async () => {
  reset();
  vendors[0].pickupVerified = true;
  const result = await linkStoreOwner({ vendorId: "kfc", email: "Thandi@KFC.test" });
  assert.deepEqual(result, { businessName: "KFC Umkomaas", alreadyLinked: false });
  assert.equal(vendors[0].userId, "owner");
  assert.equal(vendors[0].pickupVerified, false, "Changing ownership requires a fresh pin confirmation");
  const owner = users.find((u) => u.id === "owner")!;
  assert.equal(owner.role, "VENDOR");
  const address = owner.address as Row;
  assert.equal(address.profileCompletedAt, "2026-10-01", "the profile was wiped, so sign-in would send them to the customer area");
  assert.equal(address.lat, -30.2, "the pickup point did not move with the store");
  assert.deepEqual(await linkStoreOwner({ vendorId: "kfc", email: "thandi@kfc.test" }), { businessName: "KFC Umkomaas", alreadyLinked: true });
});

test("linking refuses what would strand someone or demote someone", async () => {
  reset();
  await assert.rejects(linkStoreOwner({ vendorId: "live", email: "thandi@kfc.test" }), /already belongs to r\*\*\*@shop\.test/);
  await assert.rejects(linkStoreOwner({ vendorId: "kfc", email: "ops@nowww.test" }), /role ADMIN/);
  await assert.rejects(linkStoreOwner({ vendorId: "kfc", email: "real@shop.test" }), /already owns Live Shop/);
  await assert.rejects(linkStoreOwner({ vendorId: "kfc", email: "nobody@x.test" }), /signs up at \/onboard\/customer/);
  await assert.rejects(linkStoreOwner({ vendorId: "kfc", email: "not-an-email" }), /email address/);
  assert.equal(vendors[0].userId, "placeholder");
  assert.equal(users.find((u) => u.id === "ops")!.role, "ADMIN");
});

test("two operators linking the same store at once cannot both succeed", async () => {
  reset();
  raceOwner = "someone-else"; // the store changed hands between read and write
  await assert.rejects(linkStoreOwner({ vendorId: "kfc", email: "thandi@kfc.test" }), /just changed this store's owner/);
  assert.equal(users.find((u) => u.id === "owner")!.role, "USER", "the account was made a merchant of nothing");
});

test("a pickup is confirmed only where there is one", async () => {
  reset();
  await assert.rejects(confirmStorePickup("live"), /no pickup point yet/);
  const place = await confirmStorePickup("kfc");
  assert.equal(place.businessName, "KFC Umkomaas");
  assert.equal(vendors[0].pickupVerified, true);
  await assert.rejects(confirmStorePickup("missing"), /does not exist/);
  const source = users.find(u => u.id === "placeholder")!;
  source.address = { address: "Synthetic broken pin", lat: Infinity, lng: 30 };
  await assert.rejects(confirmStorePickup("kfc"), /no pickup point yet/);
});

test("emails are masked to a recognisable minimum", () => {
  assert.equal(maskedEmail("thandi@kfc.test"), "t***@kfc.test");
  assert.equal(maskedEmail("nonsense"), "***");
});

const linkRoute = await import("../app/api/admin/go-live/link/route");
const pickupRoute = await import("../app/api/admin/go-live/pickup/route");
const post = (route: { POST: (r: Request) => Promise<Response> }, user: string, body: unknown) =>
  route.POST(new Request("https://nowww.invalid/api/admin/go-live/x", { method: "POST", headers: { "content-type": "application/json", "x-nowww-user-id": user }, body: JSON.stringify(body) }));

test("only an operator links an owner or confirms a pickup, and the pickup must be said to be checked", async () => {
  reset();
  process.env.ADMIN_REQUIRE_AUTH = "true"; // as production: the local demo's open admin is closed
  try {
    for (const user of ["owner", "realowner"]) {
      const linked = await post(linkRoute, user, { vendorId: "kfc", email: "thandi@kfc.test" });
      assert.ok(linked.status === 401 || linked.status === 403, `${user} linked a store (${linked.status})`);
      const confirmed = await post(pickupRoute, user, { vendorId: "kfc", confirmed: true });
      assert.ok(confirmed.status === 401 || confirmed.status === 403, `${user} confirmed a pickup (${confirmed.status})`);
    }
    assert.equal(vendors[0].userId, "placeholder");
    assert.equal(vendors[0].pickupVerified, false);

    assert.equal((await post(pickupRoute, "ops", { vendorId: "kfc" })).status, 400, "a pickup was confirmed without saying it was checked");
    assert.equal((await post(pickupRoute, "ops", { vendorId: "kfc", confirmed: true })).status, 200);
    assert.equal(vendors[0].pickupVerified, true);

    const live = await post(linkRoute, "ops", { vendorId: "live", email: "thandi@kfc.test" });
    assert.equal(live.status, 409, "the page could take a store from its real owner");
    assert.equal((await post(linkRoute, "ops", { vendorId: "kfc", email: "thandi@kfc.test" })).status, 200);
    assert.equal(vendors[0].userId, "owner");
  } finally {
    delete process.env.ADMIN_REQUIRE_AUTH;
  }
});

