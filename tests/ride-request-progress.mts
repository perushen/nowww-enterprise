import assert from "node:assert/strict";
import { test } from "node:test";
import { closedRidePaymentLine, pendingRidePhase, rideRequestPhase } from "../lib/ride/request-progress";

test("payment status and the passenger release gate precede the search", () => {
  const input = { paymentStatus: "PAID", dispatchReady: true, opened: true, allowed: true };
  assert.equal(pendingRidePhase(input), "searching");
  assert.equal(pendingRidePhase({ ...input, opened: false }), "queued");
  assert.equal(pendingRidePhase({ ...input, dispatchReady: false }), "queued");
  assert.equal(pendingRidePhase({ ...input, allowed: false }), "paused");
  assert.equal(pendingRidePhase({ ...input, paymentStatus: "PENDING" }), "checking_payment");
  assert.equal(pendingRidePhase({ ...input, paymentStatus: "FAILED" }), "payment");
});

test("connection loss does not end a search; a closed no-match must come from the server", () => {
  const input = { status: "PENDING", serverPhase: "searching" as const, offline: false };
  assert.equal(rideRequestPhase(input), "searching");
  assert.equal(rideRequestPhase({ ...input, offline: true }), "offline");
  assert.equal(rideRequestPhase({ ...input, status: "CANCELLED" }), null);
  assert.equal(rideRequestPhase({ ...input, status: "PENDING", serverPhase: "no_match" }), "queued");
  assert.equal(rideRequestPhase({ ...input, status: "CANCELLED", serverPhase: "no_match" }), "no_match");
  assert.equal(rideRequestPhase({ ...input, status: "ASSIGNED" }), null);
});

test("payment receipt, pending payment and confirmed refund are different statements", () => {
  assert.match(closedRidePaymentLine("PAID") ?? "", /not yet confirmed/);
  assert.match(closedRidePaymentLine("REFUNDED") ?? "", /refund is confirmed/);
  assert.match(closedRidePaymentLine("PENDING") ?? "", /still being checked/);
  assert.equal(closedRidePaymentLine("UNPAID"), null);
});
