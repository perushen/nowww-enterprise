import assert from "node:assert/strict";
import test from "node:test";
import { isPilotDiscoveryCategory, isPilotDiscoveryMerchant, isPilotDiscoveryCommand } from "../lib/pilot-discovery-scope";

test("only the grocery entry and exact named FreshStop outlet point to the first rehearsal", () => {
  assert.equal(isPilotDiscoveryCategory("grocery"), true);
  for (const id of ["food-drink", "mobility", "pharmacy", "fresh-produce", "new-category", ""]) assert.equal(isPilotDiscoveryCategory(id), false);
  assert.equal(isPilotDiscoveryMerchant("vendor_freshstop_umkomaas"), true);
  for (const id of ["vendor_foodlovers_proposal", "vendor_freshstop_other", "", "FreshStop Umkomaas"]) assert.equal(isPilotDiscoveryMerchant(id), false);
  assert.equal(isPilotDiscoveryCommand("Groceries"), true);
  for (const label of ["Rides", "Liquor (18+)", "Delivery & errands", "Offers", "New service"]) assert.equal(isPilotDiscoveryCommand(label), false);
});
