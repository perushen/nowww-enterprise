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
    assert.match(source, /GENERAL_MEANS/, `${path} names a General without saying what one is`);
  }
});

test("the basket's pay button names the amount it is about to charge", async () => {
  // Directive §12: "Pay R___", not "Confirm & continue". Measured in Chromium
  // with a local store: the review showed "Total R 18.50" and the button now
  // reads "Place order and pay R 18.50". Credit is applied only by the
  // customer on the tracking page, never here, so the quote total is the
  // charge at this step.
  const { readFileSync } = await import("node:fs");
  const basket = readFileSync(new URL("../components/agent/commerce-basket.tsx", import.meta.url), "utf8");
  assert.match(basket, /`Place order and pay \$\{money\(review\.quote\.totalCents\)\}`/);
  assert.doesNotMatch(basket, /Confirm & continue to payment/);
  // Still gated on the explicit "I have reviewed" tick.
  assert.match(basket, /disabled=\{!confirmed \|\| busy\} onClick=\{\(\)=>void checkout\(\)\}/);
});
