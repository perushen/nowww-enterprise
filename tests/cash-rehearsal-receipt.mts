import assert from "node:assert/strict";
import test from "node:test";
import { canDownloadOrderReceipt } from "../lib/order-receipt-status";

test("a completed cash rehearsal does not show a payment receipt action", () => {
  assert.equal(canDownloadOrderReceipt({ type: "GROCERY", status: "COMPLETED", paymentStatus: "PAID", cashRehearsal: true }), false);
});

test("completed paid grocery and ride orders still show payment receipt actions", () => {
  for (const type of ["GROCERY", "RIDE"]) {
    assert.equal(canDownloadOrderReceipt({ type, status: "COMPLETED", paymentStatus: "PAID" }), true);
    assert.equal(canDownloadOrderReceipt({ type, status: "COMPLETED", paymentStatus: "UNPAID" }), false);
  }
});
