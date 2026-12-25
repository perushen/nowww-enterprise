import assert from "node:assert/strict";
import test from "node:test";

/** Where a customer's order stands, and the home page line that shows it. */
const { customerOrderLine, isOpenOrder } = await import("../lib/customer-order-status");

const order = (over: Record<string, string | boolean>) => ({ id: "b1", type: "GROCERY", status: "PENDING", paymentStatus: "PAID", ...over });

test("each state says exactly what is true, never 'Done'", () => {
  assert.equal(customerOrderLine(order({ paymentStatus: "UNPAID" })), "Payment is waiting.");
  assert.equal(customerOrderLine(order({})), "Paid. Waiting for the store to accept.");
  assert.equal(customerOrderLine(order({ merchantStatus: "PREPARING" })), "The store is preparing your order.");
  assert.equal(customerOrderLine(order({ merchantStatus: "READY", fulfillment: "collection" })), "Paid. Waiting for the store to confirm readiness.");
  assert.equal(customerOrderLine(order({ merchantStatus: "READY", fulfillment: "delivery" })), "Your order is ready. Finding an Admiral to bring it.");
  assert.equal(customerOrderLine(order({ status: "ASSIGNED" })), "An Admiral is on the way to collect your order.");
  assert.equal(customerOrderLine(order({ status: "IN_PROGRESS" })), "Your order is on its way.");
  assert.equal(customerOrderLine(order({ status: "ARRIVED" })), "Your Admiral is outside.");
  assert.equal(customerOrderLine(order({ type: "RIDE", status: "PENDING" })), "Looking for an Admiral near you.");
  assert.equal(customerOrderLine(order({ type: "RIDE", status: "ASSIGNED" })), "An Admiral has accepted your ride.");
  assert.equal(customerOrderLine(order({ status: "COMPLETED" })), "Your order is complete.");
  for (const s of ["PENDING", "ASSIGNED", "IN_PROGRESS", "ARRIVED"]) {
    assert.doesNotMatch(customerOrderLine(order({ status: s })), /\bdone\b|minutes?|\bsoon\b/i, "promises something unknown");
  }
});

test("a collection order describes the store, never an Admiral", () => {
  // The store's acknowledgement moves a collection order to IN_PROGRESS while
  // preparing and ARRIVED once ready. Read as a delivery, that told a customer
  // standing at home that a General was outside.
  const collection = (over: Record<string, string | boolean>) => order({ fulfillment: "collection", ...over });
  assert.equal(customerOrderLine(collection({ status: "IN_PROGRESS", merchantStatus: "PREPARING" })), "The store is preparing your order.");
  assert.equal(customerOrderLine(collection({ status: "ARRIVED", merchantStatus: "READY", paymentReview:"CLEAR",canConfirmCollection: true })), "Your order is ready to collect.");
  assert.equal(customerOrderLine(collection({ merchantStatus: "READY" })), "Paid. Waiting for the store to confirm readiness.");
  assert.equal(customerOrderLine(collection({})), "Paid. Waiting for the store to confirm readiness.");
  assert.equal(customerOrderLine(collection({ status: "IN_PROGRESS", paymentStatus: "UNPAID" })), "Payment is waiting.");
  for (const s of ["PENDING", "IN_PROGRESS", "ARRIVED"]) {
    assert.doesNotMatch(customerOrderLine(collection({ status: s })), /Admiral/);
  }
  // A delivery keeps its own wording.
  assert.equal(customerOrderLine(order({ status: "ARRIVED", fulfillment: "delivery" })), "Your Admiral is outside.");
});

test("only open orders are offered on the home page", () => {
  assert.equal(isOpenOrder(order({})), true);
  assert.equal(isOpenOrder(order({ status: "COMPLETED" })), false);
  assert.equal(isOpenOrder(order({ status: "CANCELLED" })), false);
});

test("the home line shows only the customer's own orders, and never the handover code", async () => {
  // In local demo mode the endpoint answers an operator view with every order;
  // the line must refuse anything but the customer's own scope.
  const { readFileSync } = await import("node:fs");
  const card = readFileSync(new URL("../components/home/active-order.tsx", import.meta.url), "utf8");
  assert.match(card, /data\.scope !== "self"/, "the line would show an operator's view of every order");
  assert.doesNotMatch(card, /otp|handoverCode|pickupCode/i, "the home line reads a handover code");
  const home = readFileSync(new URL("../components/home/intent-home.tsx", import.meta.url), "utf8");
  assert.ok(home.indexOf("<ActiveOrder />") < home.indexOf('aria-label="Plan with Noah"'), "the active order is no longer above the composer");
});

test("a closed order with payment or refund review remains actionable through support, not checkout",async()=>{
 const {canReviewCustomerPayment,paymentReviewHeld,isOpenOrder,customerOrderLine}=await import("../lib/customer-order-status");
 for(const state of ["HELD","REFUND_REVIEW"] as const){const order={id:"hold",type:"GROCERY",status:"CANCELLED",paymentStatus:"PAID",paymentReview:state};assert.equal(isOpenOrder(order),true);assert.equal(paymentReviewHeld(order),true);assert.equal(canReviewCustomerPayment(order),false);assert.match(customerOrderLine(order),/Do not pay again/);}
});

test("test receipt is history, never paid, collectable, payable or action-clear",async()=>{
 const {canConfirmCollection,canReviewCustomerPayment,paymentReviewClear,matchesCustomerOrders}=await import("../lib/customer-order-status");
 for(const paymentStatus of ["TEST_PAID","TEST_REFUNDED"]){
  const row={...order({paymentStatus, status:"ARRIVED",merchantStatus:"READY",fulfillment:"collection",canConfirmCollection:true}),paymentReview:"CLEAR" as const};
  assert.equal(isOpenOrder(row),false);
  assert.equal(canConfirmCollection(row),false);
  assert.equal(canReviewCustomerPayment(row),false);
  assert.equal(paymentReviewClear(row),false);
  assert.match(customerOrderLine(row),/No real money/);
  assert.equal(matchesCustomerOrders({scope:"self",ownerId:"owner",bookings:[{...row,userId:"owner",total:12,createdAt:"2026-12-24T00:00:00Z"}]},"owner"),true);
 }
});
