import assert from "node:assert/strict";
import test from "node:test";
const pickup = { address: "Reviewed shop entrance", lat: -30.2, lng: 30.8 };
const queries: string[] = [];
let verified = true;
let current = { ...pickup };
const tx = {
  $queryRaw: async (query: { strings: string[] }) => { queries.push(query.strings.join("?")); return []; },
  vendor: { findUnique: async () => ({ userId: "owner", pickupVerified: verified, approvalStatus: "APPROVED", proposalOnly: false }) },
  user: { findUnique: async () => ({ address: current }) },
};
Object.assign(globalThis, { prisma: { $transaction: async (fn: (value: typeof tx) => Promise<unknown>) => fn(tx) } });
const { assertMerchantPickup, lockMerchantPickup, assertCheckoutPickup, readOnboardingUser } = await import("../lib/merchant-pickup");

test("delivery requires explicitly reviewed merchant pickup, not merely coordinates", () => {
  for (const pickupVerified of [undefined, false, null, "true", 1])
    assert.throws(() => assertMerchantPickup({ pickupVerified: pickupVerified as boolean, user: { address: pickup } }), /needs verification/);
  assert.deepEqual(assertMerchantPickup({ pickupVerified: true, user: { address: pickup } }), pickup);
});
test("quoted pin must match address and both coordinates, and invalid numbers fail closed", () => {
  const merchant = { pickupVerified: true, user: { address: pickup } };
  for (const changed of [{ ...pickup, lat: -30.21 }, { ...pickup, lng: 30.81 }, { ...pickup, address: "Another door" }, { ...pickup, lat: NaN }, null])
    assert.throws(() => assertMerchantPickup(merchant, changed), /changed/);
  for (const bad of [{ ...pickup, lat: Infinity }, { ...pickup, lng: 181 }, { ...pickup, address: "" }])
    assert.throws(() => assertMerchantPickup({ pickupVerified: true, user: { address: bad } }), /needs verification/);
});
test("final guard locks merchant then owning user before fresh pin validation", async () => {
  queries.length = 0; verified = true; current = { ...pickup };
  await lockMerchantPickup(tx as never, "merchant", pickup);
  assert.equal(queries.length, 2);
  assert.match(queries[0], /Vendor.*FOR SHARE/);
  assert.match(queries[1], /User.*FOR SHARE/);
  verified = false;
  await assert.rejects(lockMerchantPickup(tx as never, "merchant", pickup), /needs verification/);
  verified = true; current = { ...pickup, lat: -30.21 };
  await assert.rejects(lockMerchantPickup(tx as never, "merchant", pickup), /changed/);
});
test("legacy delivery checkout is rechecked but collection and transport are separate", async () => {
  queries.length = 0; verified = false;
  await assertCheckoutPickup({ vendorId: "merchant", fulfillment: "collection", pickup: null });
  await assertCheckoutPickup({ vendorId: null, fulfillment: "delivery", pickup: null });
  assert.equal(queries.length, 0);
  await assert.rejects(assertCheckoutPickup({ vendorId: "merchant", fulfillment: "delivery", pickup }), /needs verification/);
  verified = true; current = { ...pickup };
  await assertCheckoutPickup({ vendorId: "merchant", fulfillment: "delivery", pickup });
});
test("merchant re-onboarding rereads its profile after reciprocal locks; new customers do not need merchant locks", async () => {
  const order: string[] = []; let reads = 0;
  const profile = {
    $queryRaw: async (query: { strings: string[] }) => { order.push(query.strings.join("?")); return []; },
    user: { findUnique: async () => { reads++; order.push("read"); return { id: "owner", role: "VENDOR", address: { ...pickup, lat: reads === 1 ? -30.2 : -30.21 } }; } },
  };
  const user = await readOnboardingUser(profile as never, "owner@example.invalid");
  assert.equal(reads, 2); assert.equal((user?.address as { lat: number }).lat, -30.21);
  assert.match(order[1], /Vendor.*FOR UPDATE/); assert.match(order[2], /User.*FOR UPDATE/); assert.equal(order[3], "read");
  order.length = 0;
  profile.user.findUnique = async () => { order.push("read"); return null as never; };
  assert.equal(await readOnboardingUser(profile as never, "new@example.invalid"), null);
  assert.deepEqual(order, ["read"]);
});
