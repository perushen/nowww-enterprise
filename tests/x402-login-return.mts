import assert from "node:assert/strict";
import test from "node:test";
import { x402LoginRedirectForOrder } from "../lib/x402-login-return";
import { safeNext } from "../lib/auth/profile-validation";

test("base mainnet browser sign-in returns only to the original order", () => {
  const href = x402LoginRedirectForOrder("order_A-123", "mainnet");
  assert.equal(href, "/auth/sign-in?next=%2Fcheckout%2Fx402%2Fmainnet%3FbookingId%3Dorder_A-123");
  assert.equal(safeNext(new URL(href, "https://nowww.co.za").searchParams.get("next")),
    "/checkout/x402/mainnet?bookingId=order_A-123");
});

test("testnet sign-in uses the separate wallet network", () => {
  const href = x402LoginRedirectForOrder("test_01", "testnet");
  assert.equal(safeNext(new URL(href, "https://nowww.co.za").searchParams.get("next")),
    "/checkout/x402?bookingId=test_01");
});

test("invalid and redirect-like order identifiers never populate post-auth next", () => {
  for (const unsafe of ["", "//evil.example", "abc/../../admin", "?next=https://evil.example",
    "one&next=//evil.example", "a".repeat(101), "\n", "\\external"]) {
    assert.equal(x402LoginRedirectForOrder(unsafe,"mainnet"),"/auth/sign-in");
    assert.equal(x402LoginRedirectForOrder(unsafe,"testnet"),"/auth/sign-in");
  }
});
