import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { assertFoodloversProposalTarget, foodloversProposalPickup } from "../scripts/foodlovers-proposal-safety";

test("a new or unconfirmed proposal catalogue can be prepared", () => {
  assert.doesNotThrow(() => assertFoodloversProposalTarget(null, []));
  assert.doesNotThrow(() => assertFoodloversProposalTarget({ userId: "user_foodlovers_proposal", proposalOnly: true }, [{ vendorId: "vendor_foodlovers_proposal", priceConfirmed: false }]));
});
test("proposal seeding cannot downgrade a live merchant or confirmed products", () => {
  assert.throws(() => assertFoodloversProposalTarget({ userId: "user_foodlovers_proposal", proposalOnly: false }, []), /operational/);
  assert.throws(() => assertFoodloversProposalTarget({ userId: "another-user", proposalOnly: true }, []), /operational/);
  assert.throws(() => assertFoodloversProposalTarget(null, [{ vendorId: "vendor_foodlovers_proposal", priceConfirmed: true }]), /confirmed/);
  assert.throws(() => assertFoodloversProposalTarget(null, [{ vendorId: "another-vendor", priceConfirmed: false }]), /another merchant/);
});
test("an unspecified branch has no fabricated coordinates or city", () => {
  const pickup = foodloversProposalPickup({});
  assert.equal("lat" in pickup, false);
  assert.equal("city" in pickup, false);
  assert.match(pickup.address, /branch not selected/);
});
test("blank, incomplete, invalid and out-of-bounds coordinates are rejected", () => {
  for (const [lat, lng] of [["", ""], ["91", "30"], ["30", "181"], ["NaN", "30"], ["Infinity", "30"], ["30", ""]]) {
    assert.throws(() => foodloversProposalPickup({ FOODLOVERS_ADDRESS: "Merchant-confirmed branch", FOODLOVERS_LAT: lat, FOODLOVERS_LNG: lng }), /together/);
  }
  assert.throws(() => foodloversProposalPickup({ FOODLOVERS_LAT: "-30", FOODLOVERS_LNG: "30" }), /together/);
});
test("a supplied branch remains unverified but its coordinates are usable", () => {
  assert.deepEqual(foodloversProposalPickup({ FOODLOVERS_ADDRESS: " Branch door ", FOODLOVERS_CITY: " Durban ", FOODLOVERS_LAT: "-29.8", FOODLOVERS_LNG: "31.0" }), { address: "Branch door", city: "Durban", lat: -29.8, lng: 31 });
});

test("default proposal preparation succeeds without any database credentials", () => {
  const env = { ...process.env };
  for (const key of ["DATABASE_URL", "DIRECT_URL", "FOODLOVERS_ADDRESS", "FOODLOVERS_CITY", "FOODLOVERS_LAT", "FOODLOVERS_LNG", "NOWWW_PROPOSAL_SEED_CONFIRM"]) delete env[key];
  const dryRun = spawnSync(process.execPath, ["--import", "tsx", "scripts/seed-foodlovers-store.mts"], { env, encoding: "utf8" });
  assert.equal(dryRun.status, 0, dryRun.stderr);
  const result = JSON.parse(dryRun.stdout);
  assert.equal(result.dryRun, true);
  assert.equal(result.source, "illustrative");
  assert.equal(result.proposalOnly, true);
  assert.equal(result.priceConfirmed, false);
  assert.ok(result.products >= 200);
  assert.equal("lat" in result.pickup, false);
  const apply = spawnSync(process.execPath, ["--import", "tsx", "scripts/seed-foodlovers-store.mts", "--apply"], { env, encoding: "utf8" });
  assert.notEqual(apply.status, 0);
  assert.match(apply.stderr, /NOWWW_PROPOSAL_SEED_CONFIRM/);
});
