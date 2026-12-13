import assert from "node:assert/strict";
import test from "node:test";

/**
 * Words on the operator desk, and where an operator's alert takes them.
 * Isolated: pure functions, no database.
 */
const { attentionLabel, typeLabel, shortId, ageInWords } = await import("../components/admin/labels");
const { notificationHref } = await import("../components/site/notification-bell");

test("an unpaid checkout is not called 'awaiting assignment'", () => {
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "UNPAID" })), /Checkout not finished/);
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "PENDING" })), /Checkout not finished/);
  assert.equal(attentionLabel({ status: "PENDING", paymentStatus: "FAILED" }), "Payment failed");
});

test("a paid order's label follows the store, then the Admiral", () => {
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "PAID", merchantStatus: "PENDING" })), /waiting for the store/);
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "PAID", merchantStatus: "PREPARING" })), /store preparing/);
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "PAID", merchantStatus: "READY" })), /waiting for an Admiral/);
  assert.match(String(attentionLabel({ status: "PENDING", paymentStatus: "PAID", merchantStatus: "NOT_REQUIRED", type: "RIDE" })), /waiting for an Admiral/);
  assert.equal(attentionLabel({ status: "ASSIGNED", paymentStatus: "PAID", merchantStatus: "READY", driverId: "g" }), null);
  assert.match(
    String(attentionLabel({ status: "ARRIVED", paymentStatus: "PAID", merchantStatus: "READY", fulfillment: "collection" })),
    /customer to collect/,
  );
});

test("finished orders need nobody, unless a cancelled one still holds the money", () => {
  assert.equal(attentionLabel({ status: "COMPLETED", paymentStatus: "PAID" }), null);
  assert.equal(attentionLabel({ status: "CANCELLED", paymentStatus: "REFUNDED" }), null);
  assert.equal(attentionLabel({ status: "CANCELLED", paymentStatus: "UNPAID" }), null);
  assert.match(String(attentionLabel({ status: "CANCELLED", paymentStatus: "PAID" })), /refund not confirmed/);
});

test("types, ids and ages read as words", () => {
  assert.equal(typeLabel("GROCERY"), "Groceries");
  assert.equal(typeLabel("RIDE"), "Ride");
  assert.equal(typeLabel("SOMETHING_NEW"), "Something new");
  assert.equal(shortId("cmus3j7rt0004v27dnp4a7w6u"), "np4a7w6u");
  assert.equal(shortId("short"), "short");
  assert.equal(ageInWords(null), "never");
  assert.equal(ageInWords(42), "42 s");
  assert.equal(ageInWords(600), "10 min");
  assert.equal(ageInWords(3 * 3600 + 5 * 60), "3 h 5 min");
  assert.equal(ageInWords(5 * 86400), "5 days");
});

test("an operator alert opens the admin page it names, even for a MERCHANT_ type", () => {
  const overdue = { type: "MERCHANT_OVERDUE", data: { bookingId: "b1", href: "/admin/operations" } };
  assert.equal(notificationHref(overdue, "USER"), "/admin/operations");
  assert.equal(notificationHref(overdue, "ADMIN"), "/admin/operations");
  assert.equal(notificationHref({ type: "PICKUP_MOVED", data: { href: "/admin/approvals" } }, "ADMIN"), "/admin/approvals");
  assert.equal(notificationHref({ type: "DISPATCH_FAILED", data: { href: "/admin/operations" } }, "ADMIN"), "/admin/operations");
});

test("merchants, Admirals and customers route exactly as before", () => {
  // The merchant's copy of the same alert still opens the merchant portal.
  assert.equal(notificationHref({ type: "MERCHANT_OVERDUE", data: { bookingId: "b1", href: "/merchant" } }, "VENDOR"), "/merchant");
  assert.equal(notificationHref({ type: "ORDER_PAID", data: { bookingId: "b1" } }, "VENDOR"), "/merchant");
  assert.equal(notificationHref({ type: "JOB_REQUEST", data: { bookingId: "b1" } }, "DRIVER"), "/driver");
  assert.equal(notificationHref({ type: "DRIVER_ASSIGNED", data: { bookingId: "b1" } }, "USER"), "/track/b1");
  assert.equal(notificationHref({ type: "DISPATCH_FAILED", data: { bookingId: "b1", href: "/orders" } }, "USER"), "/orders");
  assert.equal(notificationHref({ type: "SOMETHING", data: null }, "USER"), "/orders");
  assert.equal(notificationHref({ type: "SOMETHING", data: null }, "DRIVER"), "/driver");
});

test("a customer told what the store did goes to their order, not the store console", () => {
  for (const type of ["MERCHANT_OVERDUE", "MERCHANT_ACCEPTED", "MERCHANT_READY"]) {
    assert.equal(notificationHref({ type, data: { bookingId: "b1", href: "/track/b1" } }, "USER"), "/track/b1", type);
    assert.equal(notificationHref({ type, data: { bookingId: "b1", href: "/orders" } }, "USER"), "/orders", type);
  }
  // The store's copy still opens its console.
  assert.equal(notificationHref({ type: "MERCHANT_OVERDUE", data: { bookingId: "b1", href: "/merchant" } }, "VENDOR"), "/merchant");
});
