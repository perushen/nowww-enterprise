import assert from "node:assert/strict";
import test from "node:test";
import {
  canMerchantTransition,
  canTransition,
  driverActionTarget,
  isDispatchable,
  isTerminal,
} from "../lib/booking-lifecycle";

// The transition rules used to be implied by conditional writes scattered across
// route handlers. These assert the rules themselves, independent of any handler.

const STATES = ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED", "COMPLETED", "CANCELLED"] as const;

test("a completed or cancelled order cannot move again", () => {
  for (const terminal of ["COMPLETED", "CANCELLED"] as const) {
    assert.equal(isTerminal(terminal), true);
    for (const to of STATES) assert.equal(canTransition(terminal, to), false, `${terminal} -> ${to}`);
  }
});

test("a trip cannot skip a stage", () => {
  assert.equal(canTransition("ASSIGNED", "COMPLETED"), false);
  assert.equal(canTransition("PENDING", "COMPLETED"), false);
  assert.equal(canTransition("IN_PROGRESS", "COMPLETED"), false);
  assert.equal(canTransition("ARRIVED", "COMPLETED"), true);
});

test("a driver may release an assignment back to the pool but not a trip in progress", () => {
  assert.equal(canTransition("ASSIGNED", "PENDING"), true);
  assert.equal(canTransition("IN_PROGRESS", "PENDING"), false);
  assert.equal(canTransition("ARRIVED", "PENDING"), false);
});

test("any live stage may be cancelled", () => {
  for (const from of ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED"] as const) {
    assert.equal(canTransition(from, "CANCELLED"), true, from);
  }
});

test("merchant preparation runs in order and cannot be rewound", () => {
  assert.equal(canMerchantTransition("PENDING", "PREPARING"), true);
  assert.equal(canMerchantTransition("PREPARING", "READY"), true);
  assert.equal(canMerchantTransition("PENDING", "READY"), false, "ready cannot skip preparing");
  assert.equal(canMerchantTransition("READY", "PREPARING"), false);
  assert.equal(canMerchantTransition("AWAITING_PAYMENT", "PREPARING"), false, "payment comes first");
  assert.equal(canMerchantTransition("NOT_REQUIRED", "PREPARING"), false);
});

test("every driver action maps to exactly one legal move", () => {
  for (const action of ["accept", "start", "arrive", "complete", "cancel"]) {
    const move = driverActionTarget(action);
    assert.ok(move, action);
    assert.equal(canTransition(move!.from, move!.to), true, action);
  }
  assert.equal(driverActionTarget("teleport"), null);
  assert.equal(driverActionTarget(""), null);
});

test("dispatch requires payment, merchant readiness and no existing driver", () => {
  const ready = {
    status: "PENDING" as const, paymentStatus: "PAID", dispatchReady: true,
    driverId: null, fulfillment: "delivery",
  };
  assert.equal(isDispatchable(ready), true);
  assert.equal(isDispatchable({ ...ready, paymentStatus: "UNPAID" }), false);
  assert.equal(isDispatchable({ ...ready, dispatchReady: false }), false);
  assert.equal(isDispatchable({ ...ready, driverId: "general" }), false);
  assert.equal(isDispatchable({ ...ready, status: "ASSIGNED" }), false);
  assert.equal(isDispatchable({ ...ready, fulfillment: "collection" }), false);
});
