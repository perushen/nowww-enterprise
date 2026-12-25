import assert from "node:assert/strict";
import test from "node:test";

/**
 * "General" is explained where a customer first meets it (directive §13).
 * Measured in Chromium on 23 September: the ride page said "Follow your
 * General" and the tracking page "No General has been assigned yet", with
 * nothing saying what a General is.
 */
const { GENERAL_MEANS } = await import("../lib/terms");

test("one wording, the directive's", () => {
  assert.equal(GENERAL_MEANS, "an independent driver and delivery partner");
});

test("each place a customer first meets the word explains it", async () => {
  const { readFileSync } = await import("node:fs");
  for (const path of ["components/ride/transport-request.tsx", "app/track/[id]/page.tsx", "components/home/intent-home.tsx"]) {
    const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    assert.match(source, /GENERAL_MEANS/, `${path} names an Admiral without saying what one is`);
  }
});

test("the basket confirms the quoted amount; the actual pay button names the reviewed payable amount", async () => {
  // Directive §12: "Pay R___", not "Confirm & continue". Measured in Chromium
  // with a local store: the review showed "Total R 18.50" and the button now
  // reads "Place order and pay R 18.50". Credit is applied only by the
  // customer on the tracking page, never here, so the quote total is the
  // charge at this step.
  const { readFileSync } = await import("node:fs");
  const basket = readFileSync(new URL("../components/agent/commerce-basket.tsx", import.meta.url), "utf8");
  assert.match(basket, /`Place order · \$\{money\(review\.quote\.totalCents\)\}`/);
  const checkout=readFileSync(new URL("../components/pay/checkout-button.tsx",import.meta.url),"utf8");
  assert.match(checkout,/Review payment · R /);
  assert.match(checkout,/sameReviewedCheckout\(/);
  assert.doesNotMatch(basket, /Confirm & continue to payment/);
  // Still gated on the explicit "I have reviewed" tick.
  const payButton = basket.match(/<button[^>]*disabled=\{([^}]+)\} onClick=\{\(\)=>void checkout\(\)\}/);
  assert.ok(payButton, "The pay action must keep an explicit disabled guard");
  assert.match(payButton[1], /!confirmed/, "Review consent is still required");
  assert.match(payButton[1], /\bbusy\b/, "A pending submission cannot be repeated");
  assert.match(payButton[1], /\buncertainConfirmation\b/, "An ambiguous submission must be recovered through Orders");
  // Actual mounted-browser checks in verify-noah-account-browser.mjs also
  // exercise consent, the displayed amount, expiry and late account responses.
  assert.match(basket, /owner === useSession\.getState\(\)\.userId/, "A late response must remain scoped to its account");
});
