import assert from "node:assert/strict";
import test from "node:test";
import { mainnetRefundReview } from "../lib/x402-mainnet-refund-review";
const tx="0x"+"a1".repeat(32);
const original = {
  bookingStatus:"CANCELLED", paymentStatus:"PAID", intentStatus:"PAID",
  independentlySettled:true, originalTransaction:tx,
};
test("cancelled and independently settled USDC is due back to payer", () => {
  assert.equal(mainnetRefundReview(original),"REFUND_DUE");
});
test("internal REFUNDED flag cannot assert that money was returned", () => {
  assert.equal(mainnetRefundReview({...original,paymentStatus:"REFUNDED"}),"UNVERIFIED_REFUND");
  assert.equal(mainnetRefundReview({...original,paymentStatus:"REFUNDED",refundTransaction:tx}),"UNVERIFIED_REFUND");
});
test("unknown original settlement never pretends an amount has been received",()=>{
  assert.equal(mainnetRefundReview({...original,independentlySettled:false}),"REFUND_REVIEW");
});
test("verified refund receipt can close a review and unfulfilled open orders are not automatically refunded",()=>{
  assert.equal(mainnetRefundReview({...original,refundTransaction:tx,refundIndependentlyVerified:true}),"NONE");
  assert.equal(mainnetRefundReview({...original,bookingStatus:"IN_PROGRESS"}),"NONE");
});
