import assert from "node:assert/strict";
import test from "node:test";

/**
 * Sending money out.
 *
 * Everything here is about the two ways an automated payout goes wrong: it pays
 * the wrong amount, or it pays twice. So the amount is asserted to reach the
 * provider unscaled -- ZAR's subunit is cents and a hundredfold error is the
 * most expensive mistake available in this codebase -- and every path that could
 * produce a second payment is driven.
 *
 * Isolated: no database, no provider, no network. The provider is a fetch stub
 * that records exactly what it was sent.
 */
Object.assign(process.env, {
  NODE_ENV: "test",
  PAYMENT_PROVIDER: "paystack",
  PAYSTACK_SECRET_KEY: "sk_test_transfers_for_tests",
  PAYSTACK_TRANSFERS_ENABLED: "true",
});
delete process.env.VERCEL_ENV;

type Sent = { path: string; body: Record<string, unknown> | null };
let sent: Sent[];
let reply: (path: string, body: unknown) => { status?: number; payload: unknown };

function reset() {
  sent = [];
  reply = () => ({ payload: { status: true, data: {} } });
}
reset();

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://api.paystack.co")) {
    const path = url.slice("https://api.paystack.co".length);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    sent.push({ path, body });
    const answer = reply(path, body);
    return new Response(JSON.stringify(answer.payload), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }
  return realFetch(input, init);
}) as typeof fetch;

const transfers = await import("../lib/paystack-transfers");
const { transfersConfigured } = await import("../lib/env");

test("transfers are off unless switched on deliberately", () => {
  const was = process.env.PAYSTACK_TRANSFERS_ENABLED;
  try {
    delete process.env.PAYSTACK_TRANSFERS_ENABLED;
    // A key that can take a payment is not permission to send one.
    assert.equal(transfersConfigured(), false);
    process.env.PAYSTACK_TRANSFERS_ENABLED = "false";
    assert.equal(transfersConfigured(), false);
    process.env.PAYSTACK_TRANSFERS_ENABLED = "true";
    assert.equal(transfersConfigured(), true);
  } finally {
    process.env.PAYSTACK_TRANSFERS_ENABLED = was;
  }
});

test("nothing reaches the provider while transfers are off", async () => {
  reset();
  const was = process.env.PAYSTACK_TRANSFERS_ENABLED;
  delete process.env.PAYSTACK_TRANSFERS_ENABLED;
  try {
    await assert.rejects(
      () => transfers.initiateTransfer({ recipientCode: "RCP_x", amountCents: 1000, reference: "r", reason: "test" }),
      /not enabled/i,
    );
    await assert.rejects(() => transfers.listBanks(), /not enabled/i);
    await assert.rejects(
      () => transfers.createRecipient({ accountNumber: "1234567890", bankCode: "632005", name: "Store" }),
      /not enabled/i,
    );
    assert.deepEqual(sent, [], "the provider must not be called at all");
  } finally {
    process.env.PAYSTACK_TRANSFERS_ENABLED = was;
  }
});

test("the amount reaches the provider in cents, unscaled", async () => {
  reset();
  reply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "nowww-payout-abc", status: "pending", amount: 123456, currency: "ZAR" } } });
  const outcome = await transfers.initiateTransfer({
    recipientCode: "RCP_x", amountCents: 123456, reference: "nowww-payout-abc", reason: "Merchant payout",
  });
  // R1 234,56 is 123456 cents. Not 12345600.
  assert.equal(sent[0].body?.amount, 123456);
  assert.equal(outcome.amountCents, 123456);
  assert.equal(sent[0].body?.currency, "ZAR");
  assert.equal(sent[0].body?.source, "balance");
});

test("a transfer of nothing, or of a fraction of a cent, is refused before the provider", async () => {
  reset();
  for (const amountCents of [0, -100, 10.5, Number.NaN]) {
    await assert.rejects(
      () => transfers.initiateTransfer({ recipientCode: "RCP_x", amountCents, reference: "r", reason: "test" }),
      /whole number of cents/,
    );
  }
  assert.deepEqual(sent, []);
});

test("our reference is what is sent, because it is the idempotency key", async () => {
  reset();
  reply = () => ({ payload: { status: true, data: { transfer_code: "TRF_1", reference: "nowww-payout-abc", status: "pending", amount: 500, currency: "ZAR" } } });
  await transfers.initiateTransfer({ recipientCode: "RCP_x", amountCents: 500, reference: "nowww-payout-abc", reason: "x" });
  assert.equal(sent[0].body?.reference, "nowww-payout-abc");
});

test("creating a recipient sends the account number and keeps only four digits of it", async () => {
  reset();
  reply = () => ({
    payload: {
      status: true,
      data: {
        recipient_code: "RCP_live",
        currency: "ZAR",
        details: { account_number: "62012345678", account_name: "OM3GA HOLDINGS PTY LTD", bank_name: "FNB" },
      },
    },
  });
  const created = await transfers.createRecipient({
    accountNumber: "6201 2345 678", bankCode: "250655", name: "Om3ga Holdings",
  });
  // Spaces stripped on the way out, because that is how people write them down.
  assert.equal(sent[0].body?.account_number, "62012345678");
  assert.equal(sent[0].body?.type, "basa");
  assert.equal(created.recipientCode, "RCP_live");
  assert.equal(created.last4, "5678");
  // The bank's spelling of the holder, not the operator's typing. This is the one
  // chance to notice the letter and the account name disagree.
  assert.equal(created.accountName, "OM3GA HOLDINGS PTY LTD");
  assert.equal(created.bankName, "FNB");
  // Nothing longer than four digits comes back out.
  assert.ok(!JSON.stringify(created).includes("62012345678"), "the account number must not be returned");
});

test("a provider that returns no recipient is an error, not a recipient of undefined", async () => {
  reset();
  reply = () => ({ payload: { status: true, data: { currency: "ZAR" } } });
  await assert.rejects(
    () => transfers.createRecipient({ accountNumber: "1234567890", bankCode: "632005", name: "Store" }),
    /did not return a recipient/,
  );
});

test("waiting for a one-time pin is its own outcome, not pending and not an error", async () => {
  reset();
  // An account with Transfers OTP on cannot be paid from a server. Reporting
  // "pending" would have an operator watching a payment that will never move.
  reply = () => ({ payload: { status: true, data: { transfer_code: "TRF_otp", reference: "r", status: "otp", amount: 100, currency: "ZAR" } } });
  const outcome = await transfers.initiateTransfer({ recipientCode: "RCP_x", amountCents: 100, reference: "r", reason: "x" });
  assert.equal(outcome.status, "otp");
  assert.equal(transfers.payoutStatusFor("otp"), "PENDING", "it has not failed, so it must not be written off");
});

test("only success is paid, and only a known failure is reversed", () => {
  assert.equal(transfers.payoutStatusFor("success"), "RECORDED");
  for (const bad of ["failed", "reversed", "abandoned", "FAILED"]) {
    assert.equal(transfers.payoutStatusFor(bad), "REVERSED", bad);
  }
  // Anything this code has not seen stays pending. Guessing "paid" loses money;
  // guessing "failed" pays twice.
  for (const unknown of ["pending", "otp", "queued", "", "something new"]) {
    assert.equal(transfers.payoutStatusFor(unknown), "PENDING", unknown);
  }
});

test("a provider error does not carry the account number into the message", async () => {
  reset();
  reply = () => ({ status: 400, payload: { status: false, message: "Invalid account number 62012345678" } });
  await assert.rejects(
    () => transfers.createRecipient({ accountNumber: "62012345678", bankCode: "250655", name: "Store" }),
    (err: Error) => {
      assert.ok(!err.message.includes("62012345678"), `leaked: ${err.message}`);
      return true;
    },
  );
});

test("the banks list is narrowed to what a picker can use", async () => {
  reset();
  reply = () => ({
    payload: {
      status: true,
      data: [
        { name: "FNB", code: "250655", currency: "ZAR" },
        { name: "Standard Bank", code: "051001", currency: "ZAR" },
        { nonsense: true },
      ],
    },
  });
  const banks = await transfers.listBanks();
  assert.equal(banks.length, 2);
  assert.deepEqual(banks.map((b) => b.code), ["250655", "051001"]);
  assert.match(sent[0].path, /^\/bank\?currency=ZAR$/);
});

test("this file never logs, because the account number passes through it", async () => {
  const source = (await import("node:fs"))
    .readFileSync(new URL("../lib/paystack-transfers.ts", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/console\.|logEvent/.test(source), "a log line here is a bank account in a log file");
});

/**
 * Keeping Transfers OTP on is a defence, not a misconfiguration.
 *
 * With it on, a leaked secret key cannot empty the balance by itself: each
 * payment needs a pin sent to a phone the key does not have. So the pin path is
 * supported properly, and the pin is held to the same rule as the account
 * number -- through the process once, never written down.
 */
test("a pin releases a held transfer", async () => {
  reset();
  reply = () => ({ payload: { status: true, data: { transfer_code: "TRF_held", reference: "r", status: "success", amount: 5_000, currency: "ZAR" } } });
  const outcome = await transfers.finalizeTransfer("TRF_held", "123456");
  assert.equal(sent[0].path, "/transfer/finalize_transfer");
  assert.equal(sent[0].body?.transfer_code, "TRF_held");
  assert.equal(sent[0].body?.otp, "123456");
  assert.equal(transfers.payoutStatusFor(outcome.status), "RECORDED");
});

test("something that is not a pin never reaches the provider", async () => {
  reset();
  for (const bad of ["", "12", "abcdef", "12345678901", "1234 5678"]) {
    await assert.rejects(() => transfers.finalizeTransfer("TRF_held", bad), /one-time pin is 4 to 10 digits/, bad);
  }
  assert.equal(sent.length, 0);
});

test("a pin can be sent again for the one that arrived too late", async () => {
  reset();
  reply = () => ({ payload: { status: true, data: {} } });
  await transfers.resendTransferOtp("TRF_held");
  assert.equal(sent[0].path, "/transfer/resend_otp");
  assert.equal(sent[0].body?.transfer_code, "TRF_held");
  assert.equal(sent[0].body?.reason, "resend_otp");
});

test("a refused pin leaves the transfer unresolved rather than written off", async () => {
  reset();
  reply = () => ({ status: 400, payload: { status: false, message: "Invalid OTP" } });
  await assert.rejects(() => transfers.finalizeTransfer("TRF_held", "000000"));
  // Writing it off would let the same money be sent a second time; treating it
  // as sent would lose it. It stays pending, which is what the route does.
  assert.equal(transfers.payoutStatusFor("otp"), "PENDING");
});


test("transfer webhooks carry verified reference, amount and currency rather than payload claims", async () => {
  reset();
  const reference = "nowww-payout-owned";
  reply = () => ({ payload: { status: true, data: { reference, transfer_code: "TRF_owned", status: "reversed", amount: 12345, currency: "ZAR" } } });
  const verdict = await transfers.readTransferEvent({ event: "transfer.success", data: { reference, amount: 1, status: "success", currency: "NGN" } });
  assert.deepEqual(verdict, { reference, status: "REVERSED", transferCode: "TRF_owned", providerStatus: "reversed", amountCents: 12345, currency: "ZAR", verifiedReference: reference });
  assert.equal(sent[0].path, `/transfer/verify/${reference}`);
  reply = () => ({ payload: { status: true, data: { reference: "foreign-provider-reference", transfer_code: "TRF_other", status: "reversed", amount: 12345, currency: "ZAR" } } });
  const mismatch = await transfers.readTransferEvent({ event: "transfer.reversed", data: { reference } });
  assert.equal(mismatch?.reference, reference);
  assert.equal(mismatch?.verifiedReference, "foreign-provider-reference", "The settlement helper needs both facts to reject the mismatch");
});
