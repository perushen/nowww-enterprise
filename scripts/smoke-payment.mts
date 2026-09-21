/**
 * Prove the charge path works against Paystack itself.
 *
 * verify:lifecycle walks both money journeys and settles through the `demo`
 * provider -- the deterministic in-process path -- so Paystack has never been
 * asked to do anything. tests/paystack.mts proves our handling of shapes we
 * invented. Between them, the thing that takes a customer's money has never
 * spoken to the payment provider.
 *
 * This asks Paystack, through our own client and our own validators, with the
 * exact payload lib/paystack-payments.ts builds. It answers the questions that
 * otherwise get answered by the first real customer:
 *
 *   - does the account accept this key at all
 *   - does it accept ZAR
 *   - does it return a checkout URL our own validator will accept
 *   - is the amount the exact number of cents, not a hundred times it
 *   - does an unknown reference fail the way our code expects
 *
 * WHAT IT DOES NOT DO. It never completes a payment: a hosted checkout needs a
 * browser and a card. It initialises a transaction that is then abandoned, which
 * is what an unfinished checkout already looks like to Paystack. It creates
 * nothing in this platform's database and touches no booking.
 *
 * REFUSES A LIVE KEY. This initialises real transactions; against a live key
 * those are real. Test keys only, and it checks rather than trusting the caller.
 *
 *   PAYSTACK_SECRET_KEY=sk_test_... NEXT_PUBLIC_APP_URL=https://nowww.co.za \
 *   npx tsx scripts/smoke-payment.mts
 */

import { randomUUID } from "node:crypto";

const key = process.env.PAYSTACK_SECRET_KEY?.trim();
if (!key) {
  console.error("Refusing to run: PAYSTACK_SECRET_KEY is not set.");
  process.exit(1);
}
if (!key.startsWith("sk_test_")) {
  console.error(
    "Refusing to run with a key that is not a test key.\n" +
      "This initialises real transactions at the provider. Use sk_test_...",
  );
  process.exit(1);
}
Object.assign(process.env, {
  NODE_ENV: process.env.NODE_ENV || "test",
  PAYMENT_PROVIDER: "paystack",
});

const { paystackRequest, paystackCheckoutUrl, PaystackError, verifyPaystackTransaction } =
  await import("../lib/paystack");
const { paystackMode, hasPaystack, appUrl } = await import("../lib/env");

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: boolean, detail?: string) {
  if (condition) { passed++; console.log(`  ok  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}

/**
 * PaystackError deliberately says the same bland thing to everyone, because its
 * message reaches customers. An operator running this smoke needs to know which
 * failure they have: 401 means the key is wrong, and no amount of retrying will
 * fix it. The status lives on the error; only this script prints it.
 */
function describe(err: unknown): string {
  if (err instanceof PaystackError) {
    const meaning =
      err.status === 401 ? "the key was rejected"
      : err.status === 404 ? "not found"
      : err.status === 400 ? "the provider refused the payload"
      : "the provider failed";
    return `HTTP ${err.status} — ${meaning}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/** R12,34. Small on purpose, and above Paystack's minimum. */
const AMOUNT_CENTS = 1234;

try {
  console.log("\nThe charge path, against Paystack\n");

  check("the key is recognised as a test key", paystackMode() === "test", paystackMode());
  check("and checkout is therefore enabled", hasPaystack());

  // ---- the call our checkout actually makes -----------------------------
  const reference = `nowww-smoke-${randomUUID()}`;
  let checkout: { authorization_url: string; reference: string } | null = null;
  let initError = "";
  try {
    checkout = await paystackRequest<{ authorization_url: string; reference: string }>(
      "/transaction/initialize",
      {
        // The same shape lib/paystack-payments.ts sends.
        email: "smoke@nowww.co.za",
        amount: AMOUNT_CENTS,
        currency: "ZAR",
        reference,
        callback_url: `${appUrl()}/checkout/success?provider=paystack`,
        metadata: JSON.stringify({ smoke: true }),
      },
    );
  } catch (err) {
    initError = describe(err);
  }
  check("the provider accepts our key and our payload", Boolean(checkout), initError);

  if (checkout) {
    check("and echoes back the reference we chose", checkout.reference === reference,
      `sent ${reference}, got ${checkout.reference}`);

    // Our own validator, not a substring check: it refuses anything that is not
    // an https checkout.paystack.com URL with no credentials and no port.
    let url = "";
    let urlError = "";
    try { url = paystackCheckoutUrl(checkout.authorization_url); }
    catch (err) { urlError = err instanceof Error ? err.message : String(err); }
    check("the checkout address passes our own validator", Boolean(url), urlError || checkout.authorization_url);

    // ---- THE HUNDREDFOLD TRAP, on the charge side -----------------------
    // ZAR's subunit is cents, so 1234 means R12,34. If anything multiplied on
    // the way out, the provider now holds a transaction for R1 234,00.
    const verified = await verifyPaystackTransaction(reference);
    check("the provider holds the exact cents we sent", verified.amount === AMOUNT_CENTS,
      `sent ${AMOUNT_CENTS}, provider holds ${verified.amount}`);
    check("in rands", String(verified.currency).toUpperCase() === "ZAR", String(verified.currency));
    // Initialised and not paid. Anything else would mean this script completed a
    // payment, which it must never do.
    check("and it is unpaid, because nothing here completes a payment",
      verified.status !== "success", String(verified.status));
    check("on the test domain, not the live one",
      String(verified.domain).toLowerCase() === "test", String(verified.domain));
  }

  // ---- an unknown reference must fail the way our code expects ----------
  let unknown: unknown = null;
  let unknownError: unknown = null;
  try { unknown = await verifyPaystackTransaction(`nowww-smoke-absent-${randomUUID()}`); }
  catch (err) { unknownError = err; }
  check("an unknown reference raises rather than returning something",
    unknown === null && unknownError !== null);
  check("and raises our own error type, not a bare fetch failure",
    unknownError instanceof PaystackError,
    unknownError instanceof Error ? unknownError.constructor.name : String(unknownError));
  check("whose message names no internals",
    unknownError instanceof Error && !/paystack\.co|Bearer|sk_test/i.test(unknownError.message),
    unknownError instanceof Error ? unknownError.message : "");
} catch (error) {
  failures.push(`threw: ${error instanceof Error ? error.message : String(error)}`);
  console.error("\nUnhandled failure:", error instanceof Error ? error.message : error);
}

console.log(`\n${passed} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("The provider accepts our key, our currency, our payload and our amount.");
console.log("A transaction was initialised and left unpaid. Nothing was charged.");
