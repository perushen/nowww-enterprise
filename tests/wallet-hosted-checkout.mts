import assert from "node:assert/strict";
import test from "node:test";
import { nativeHostedCheckoutUrl } from "../lib/checkout-url";

test("native Checkout opens the exact hosted Paystack or Stripe attempt in the browser", () => {
  assert.equal(nativeHostedCheckoutUrl({ mode: "paystack", url: "https://checkout.paystack.com/reference" }), "https://checkout.paystack.com/reference");
  assert.equal(nativeHostedCheckoutUrl({ mode: "stripe", url: "https://checkout.stripe.com/c/pay/reference" }), "https://checkout.stripe.com/c/pay/reference");
});

test("unsupported or mismatched native hosted attempts never produce a browser destination", () => {
  for (const url of ["http://checkout.paystack.com/reference", "https://checkout.paystack.com.invalid/reference", "https://checkout.stripe.com/c/pay", "intent://checkout.paystack.com/reference", "https://user@checkout.paystack.com/reference", "https://checkout.paystack.com:444/reference", undefined]) {
    assert.throws(() => nativeHostedCheckoutUrl({ mode: "paystack", url }));
  }
  assert.throws(() => nativeHostedCheckoutUrl({ mode: "unknown", url: "https://checkout.paystack.com/reference" }));
});

test("local demo settlement never opens a provider tab", () => {
  assert.equal(nativeHostedCheckoutUrl({ mode: "demo", url: "https://nowww.invalid/checkout/success" }), null);
});
