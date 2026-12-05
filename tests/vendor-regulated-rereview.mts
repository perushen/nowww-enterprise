import assert from "node:assert/strict";
import test from "node:test";

/**
 * Owner decision: an approved store that adds a licensed or age-gated service
 * (liquor, cannabis, pharmacy) goes back to an operator before it can sell
 * them. Found in the security audit: PATCH /api/vendors/me changed services
 * with no re-review, and the product checks trust vendor.services.
 */
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

type Row = Record<string, unknown>;
const owner = { id: "merchant", role: "VENDOR", name: "M", email: "m@test.invalid", phone: "+27821111111", supabaseId: null, address: { city: "Umkomaas" } };
let vendor: Row;
let saved: Row = {};
const specific: Record<string, Row> = {
  user: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === owner.id ? owner : null), update: async () => owner, findMany: async () => [] },
  vendor: {
    findUnique: async () => ({ ...vendor, user: owner }),
    update: async ({ data }: { data: Row }) => { saved = data; return { id: "store", businessName: "Corner Store", ...vendor, ...data }; },
  },
};
const harmless = new Proxy({}, { get: (_t, key: string) => async () => (key === "findMany" ? [] : key.endsWith("Many") ? { count: 0 } : null) });
const db: Row = new Proxy(specific, { get: (target, key: string) => (key in target ? target[key] : harmless) });
Object.assign(globalThis, { prisma: new Proxy(db, { get: (target, key: string) => (key === "$transaction" ? async (fn: (tx: unknown) => unknown) => fn(db) : (target as Row)[key]) }) });

const profile = await import("../app/api/vendors/me/route");
const patch = (body: unknown) => profile.PATCH(new Request("https://nowww.invalid/api/vendors/me", {
  method: "PATCH", headers: { "content-type": "application/json", "x-nowww-user-id": "merchant" }, body: JSON.stringify(body),
}));

test("an approved store adding liquor goes back for review", async () => {
  vendor = { id: "store", businessName: "Corner Store", services: ["GROCERY"], approvalStatus: "APPROVED", pickupVerified: true, proposalOnly: false };
  const res = await patch({ services: ["GROCERY", "LIQUOR"] });
  assert.equal(res.status, 200);
  assert.equal(saved.approvalStatus, "SUBMITTED");
  assert.equal(saved.approvedById, null);
  assert.match(String(saved.approvalNote), /liquor/);
  assert.match((await res.json()).notice, /review/);
});

test("an approved store adding an ordinary service stays approved", async () => {
  vendor = { id: "store", businessName: "Corner Store", services: ["GROCERY"], approvalStatus: "APPROVED", pickupVerified: true, proposalOnly: false };
  await patch({ services: ["GROCERY", "BEAUTY"] });
  assert.equal(saved.approvalStatus, undefined);
});

test("a store that already sells pharmacy is not sent back for keeping it", async () => {
  vendor = { id: "store", businessName: "Corner Store", services: ["PHARMACY"], approvalStatus: "APPROVED", pickupVerified: true, proposalOnly: false };
  await patch({ services: ["PHARMACY", "GROCERY"] });
  assert.equal(saved.approvalStatus, undefined);
});
