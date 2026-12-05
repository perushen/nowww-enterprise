import assert from "node:assert/strict";
import test from "node:test";

/**
 * The page a customer lands on after paying.
 *
 * The defect this guards: a connection that dropped on the way back from the
 * payment page was reported as "Payment not confirmed ... before making another
 * payment", the same words as a payment that did not happen. On the one screen
 * where the obvious next step is to pay again, a failure to ask must never read
 * as an answer.
 */
const { checkPayment, paymentCheckUrl, returnParams } = await import("../lib/payment-return");

const paystack = returnParams(new URLSearchParams("provider=paystack&trxref=T1&reference=T1"));
const json = (body: unknown, status = 200) => async () =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("a lost connection is 'offline', never 'not confirmed'", async () => {
  for (const error of [new TypeError("Failed to fetch"), new Error("No connection. Check your signal and try again.")]) {
    const result = await checkPayment(paystack, async () => { throw error; });
    assert.deepEqual(result, { status: "offline" });
  }
});

test("a body cut off mid-read is also 'offline'", async () => {
  const truncated = async () => ({ ok: true, status: 200, json: async () => { throw new TypeError("network error"); } }) as unknown as Response;
  assert.deepEqual(await checkPayment(paystack, truncated), { status: "offline" });
});

test("only an answer from NOWWW can say a payment is not confirmed", async () => {
  // The server's refusal, a verification failure, a proxy's HTML error page.
  assert.equal((await checkPayment(paystack, json({ error: "Payment not found" }, 404))).status, "unverified");
  assert.equal((await checkPayment(paystack, json({ error: "Payment could not be verified." }, 502))).status, "unverified");
  const html = async () => new Response("<html>Bad gateway</html>", { status: 502 });
  assert.equal((await checkPayment(paystack, html)).status, "unverified");
  // No reference at all is not something asking again would fix.
  assert.equal((await checkPayment(returnParams(new URLSearchParams("")), json({}))).status, "unverified");
});

test("paid and pending are read from each route's own shape", async () => {
  assert.deepEqual(
    await checkPayment(paystack, json({ ok: true, bookingId: "b1", paymentStatus: "paid", testMode: true })),
    { status: "paid", id: "b1", testMode: true });
  assert.deepEqual(
    await checkPayment(paystack, json({ ok: true, bookingId: "b1", paymentStatus: "pending", testMode: false })),
    { status: "pending", id: "b1", testMode: false });
  const demo = returnParams(new URLSearchParams("booking_id=b2&demo=1&provider=demo"));
  assert.deepEqual(
    await checkPayment(demo, json({ booking: { id: "b2", paymentStatus: "PAID", aiAgentLog: { testMode: true } } })),
    { status: "paid", id: "b2", testMode: true });
  // A booking route answer is never mistaken for a provider one, or vice versa.
  assert.equal((await checkPayment(demo, json({ paymentStatus: "paid" }))).status, "unverified");
});

test("each return lands on the check for its provider, with the reference escaped", () => {
  assert.equal(paymentCheckUrl(paystack), "/api/checkout/paystack/confirm?reference=T1");
  assert.equal(paymentCheckUrl(returnParams(new URLSearchParams("provider=paystack&trxref=a%26b"))),
    "/api/checkout/paystack/confirm?reference=a%26b");
  assert.equal(paymentCheckUrl(returnParams(new URLSearchParams("session_id=cs_1&provider=stripe"))),
    "/api/checkout/confirm?session_id=cs_1");
  // A reference without provider=paystack is not treated as Paystack's.
  assert.equal(paymentCheckUrl(returnParams(new URLSearchParams("reference=T1&booking_id=b3"))), "/api/bookings/b3");
});

test("a deliberate cancel is still a cancel", async () => {
  await assert.rejects(checkPayment(paystack, async () => { throw new DOMException("aborted", "AbortError"); }),
    (e: Error) => e.name === "AbortError");
});

test("the page asks through this module and apiFetch, and retries when back online", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/checkout/success/page.tsx", import.meta.url), "utf8");
  assert.match(page, /checkPayment\(params, \(url\) => apiFetch\(/);
  assert.match(page, /addEventListener\("online"/);
  assert.doesNotMatch(page, /[^A-Za-z.]fetch\(/, "the page calls fetch directly again");
  // The offline wording must not tell a customer who may have paid to pay.
  const offline = /offline: "([^"]+)"/.exec(page.slice(page.indexOf("const BODY")));
  assert.ok(offline, "no offline wording");
  assert.match(offline[1], /Do not pay again/);
});

test("a payment the provider says failed is 'failed', not left pending", async () => {
  // Paystack's "failed" or "abandoned" is a final answer for that attempt.
  // Reading it as "pending ... before trying again" left a customer waiting
  // for a payment that was never coming.
  assert.deepEqual(
    await checkPayment(paystack, json({ ok: true, bookingId: "b1", paymentStatus: "failed", testMode: false })),
    { status: "failed", id: "b1", testMode: false });
  const demo = returnParams(new URLSearchParams("booking_id=b2&demo=1&provider=demo"));
  assert.equal((await checkPayment(demo, json({ booking: { id: "b2", paymentStatus: "FAILED" } }))).status, "failed");
  // Only a provider answer in the provider's shape counts.
  assert.equal((await checkPayment(demo, json({ paymentStatus: "failed" }))).status, "unverified");
  assert.equal((await checkPayment(paystack, json({ booking: { paymentStatus: "FAILED" } }))).status, "unverified");
});

test("the failed page says so plainly and offers to pay again on the order", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/checkout/success/page.tsx", import.meta.url), "utf8");
  assert.match(page, /failed: "Your payment did not go through\."/);
  // The retry goes through the order page, whose pay button reopens the same
  // checkout and reference, never straight to a new charge.
  assert.match(page, /status === "failed" && id \?[\s\S]*?href=\{`\/track\/\$\{id\}`\}[\s\S]*?Try paying again/);
});

test("a late Paystack payment on a cancelled booking is not a fulfilment confirmation", async () => {
  assert.deepEqual(
    await checkPayment(paystack, json({ ok: true, bookingId: "b1", bookingStatus: "CANCELLED", paymentStatus: "paid", testMode: false })),
    { status: "cancelled", id: "b1", paymentObserved: true, testMode: false },
  );
});

test("a checkout return for a cancelled booking never asks the customer to pay again", async () => {
  const stripe = returnParams(new URLSearchParams("session_id=cs_1&provider=stripe"));
  for (const paymentStatus of ["failed", "pending", "unpaid"]) {
    assert.deepEqual(
      await checkPayment(stripe, json({ ok: true, bookingId: "s1", bookingStatus: "CANCELLED", paymentStatus, testMode: true })),
      { status: "cancelled", id: "s1", paymentObserved: false, testMode: true },
    );
  }
  const demo = returnParams(new URLSearchParams("booking_id=b2&demo=1&provider=demo"));
  assert.equal((await checkPayment(demo, json({ booking: { id: "b2", status: "CANCELLED", paymentStatus: "FAILED" } }))).status, "cancelled");
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../app/checkout/success/page.tsx", import.meta.url), "utf8");
  assert.match(page, /cancelled: "Do not pay again/);
  assert.match(page, /result.status === "cancelled" && result.paymentObserved[\s\S]*?Check your order for refund updates/);
  assert.match(page, /status === "failed" && id \?/);
});

test("a successful HTTP response does not imply that a payment is pending", async () => {
  const stripe = returnParams(new URLSearchParams("session_id=cs_1&provider=stripe"));
  const booking = returnParams(new URLSearchParams("booking_id=b1"));
  for (const body of [{}, [], { error: "unknown" }, { paymentStatus: "future_state" }]) {
    for (const params of [paystack, stripe, booking]) {
      assert.deepEqual(await checkPayment(params, json(body)), { status: "unverified" });
    }
  }
  assert.deepEqual(await checkPayment(paystack, json({ paymentStatus: "unpaid" })), { status: "unverified" });
  assert.equal((await checkPayment(stripe, json({ bookingId: "b1", paymentStatus: "unpaid" }))).status, "pending");
  assert.equal((await checkPayment(booking, json({ booking: { id: "b1", paymentStatus: "PENDING" } }))).status, "pending");
});
