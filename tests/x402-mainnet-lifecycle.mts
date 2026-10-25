import assert from "node:assert/strict";
import test from "node:test";
import { authorizeMainnetTransition, nextMainnetRecoveryAction, MAINNET_STATES } from "../lib/x402-mainnet-lifecycle";

test("payment is never settled or paid without a verified durable receipt", () => {
 for (const prior of MAINNET_STATES) for (const next of ["SETTLED", "PAID"] as const)
  assert.equal(authorizeMainnetTransition({ previous: prior, next, source: "customer", confirmedReceipt: false }), false);
 assert.equal(authorizeMainnetTransition({ previous: "SETTLING", next: "SETTLED", source: "settlement", confirmedReceipt: true }), true);
 assert.equal(authorizeMainnetTransition({ previous: "SETTLED", next: "PAID", source: "accounting", confirmedReceipt: true }), true);
});
test("unknown settlement must reconcile and never be resent", () => {
 assert.equal(nextMainnetRecoveryAction("UNKNOWN"), "RECONCILE");
 assert.equal(nextMainnetRecoveryAction("SETTLING"), "RECONCILE");
 assert.equal(nextMainnetRecoveryAction("SETTLED"), "POST_ACCOUNTING");
 assert.equal(authorizeMainnetTransition({ previous: "UNKNOWN", next: "VERIFYING", source: "customer", confirmedReceipt: true }), false);
 assert.equal(authorizeMainnetTransition({ previous: "REJECTED", next: "PREPARED", source: "customer", confirmedReceipt: false }), false);
 assert.equal(authorizeMainnetTransition({ previous: "PAID", next: "VERIFYING", source: "customer", confirmedReceipt: true }), false);
});
test("verification alone cannot mark a payment paid", () => {
 assert.equal(authorizeMainnetTransition({ previous: "VERIFYING", next: "SETTLING", source: "verification", confirmedReceipt: false }), true);
 assert.equal(authorizeMainnetTransition({ previous: "VERIFYING", next: "PAID", source: "verification", confirmedReceipt: true }), false);
});
