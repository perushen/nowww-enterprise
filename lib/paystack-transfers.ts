import { PaystackError, paystackRequest } from "@/lib/paystack";
import { transfersConfigured } from "@/lib/env";

/**
 * Sending money out through Paystack.
 *
 * The provider half only: every function here talks to Paystack and none of them
 * touches the database. What a transfer means for what a merchant is owed lives
 * in lib/payouts.ts, which owns every write to Payout.
 *
 * THE ACCOUNT NUMBER PASSES THROUGH HERE AND IS NEVER KEPT.
 *
 * `createRecipient` is the only function that sees one. It hands it to Paystack,
 * which returns an opaque recipient code, and that code is what the platform
 * stores. The number is not logged, not returned, and not written down. It is in
 * memory for the length of one request and then gone. That is why this file must
 * never grow a console.log.
 *
 * ON AMOUNTS. Paystack takes the subunit of the currency, and for ZAR that is
 * cents, so `amountCents` is passed straight through with no multiplication. A
 * hundredfold error here is the most expensive mistake available in this
 * codebase, so there is a test asserting the number is not scaled, and the first
 * live transfer must still be a deliberate low-value one -- the same acceptance
 * check docs/PAYSTACK_SETUP.md already demands of the charge side.
 */

export class TransfersUnavailable extends Error {
  readonly status = 503;
  constructor(message = "Transfers are not enabled on this deployment.") {
    super(message);
    this.name = "TransfersUnavailable";
  }
}

function assertEnabled() {
  if (!transfersConfigured()) throw new TransfersUnavailable();
}

export type Bank = { name: string; code: string; currency: string };

/** The banks Paystack will pay, for the operator's picker. */
export async function listBanks(currency = "ZAR"): Promise<Bank[]> {
  assertEnabled();
  const banks = await paystackRequest<Array<{ name: string; code: string; currency: string }>>(
    `/bank?currency=${encodeURIComponent(currency)}`,
  );
  return banks
    .filter((b) => typeof b?.code === "string" && typeof b?.name === "string")
    .map((b) => ({ name: b.name, code: b.code, currency: b.currency }));
}

 type CreatedRecipient = {
  recipientCode: string;
  bankName: string;
  /** Last four digits, which is all the platform keeps. */
  last4: string;
  /** The holder as the bank returned it, which is not always what was typed. */
  accountName: string;
  currency: string;
};

/**
 * Register a bank account with Paystack and get back a code for it.
 *
 * The returned account name is the bank's, not the operator's typing. That
 * matters: it is the one chance to notice that the letter says one company and
 * the account belongs to another, so it is surfaced for the operator to confirm
 * rather than quietly accepted.
 */
export async function createRecipient(input: {
  accountNumber: string;
  bankCode: string;
  name: string;
  currency?: string;
}): Promise<CreatedRecipient> {
  assertEnabled();
  const accountNumber = input.accountNumber.replace(/\s/g, "");
  const created = await paystackRequest<{
    recipient_code: string;
    currency?: string;
    details?: { account_number?: string; account_name?: string | null; bank_name?: string | null };
  }>("/transferrecipient", {
    type: "basa",
    name: input.name,
    account_number: accountNumber,
    bank_code: input.bankCode,
    currency: input.currency ?? "ZAR",
  });

  if (!created?.recipient_code) throw new Error("The payment provider did not return a recipient for that account.");
  return {
    recipientCode: created.recipient_code,
    bankName: created.details?.bank_name || "Unknown bank",
    // Derived from what Paystack echoes back, so a typo that reached the
    // provider is visible rather than masked by what was typed locally.
    last4: (created.details?.account_number || accountNumber).slice(-4),
    accountName: created.details?.account_name || input.name,
    currency: created.currency || input.currency || "ZAR",
  };
}

/**
 * What Paystack said about a transfer.
 *
 * `otp` is its own outcome rather than an error. An account with Transfers OTP
 * switched on cannot be paid from a server, and the fix is a setting in the
 * Paystack dashboard, not a retry. Telling an operator "pending" when Paystack is
 * waiting for a one-time pin would have them watching a payment that is never
 * going to move.
 */
 type TransferOutcome = {
  transferCode: string;
  reference: string;
  /** Paystack's own word: success, pending, otp, failed, reversed, abandoned. */
  status: string;
  amountCents: number;
  currency: string;
};

function readTransfer(data: {
  transfer_code?: string; reference?: string; status?: string; amount?: number; currency?: string; domain?:string;
}): TransferOutcome {
  if(data.domain!==undefined&&data.domain!=="live")throw new TransfersUnavailable("Provider reported a non-live transfer; no commercial payout was settled.");
  return {
    transferCode: String(data.transfer_code ?? ""),
    reference: String(data.reference ?? ""),
    status: String(data.status ?? "unknown").toLowerCase(),
    // Back out in the same unit it went in. No division: ZAR's subunit is cents.
    amountCents: Number.isFinite(data.amount) ? Number(data.amount) : 0,
    currency: String(data.currency ?? "ZAR"),
  };
}

/**
 * Send one payment.
 *
 * `reference` is ours and is the idempotency key: Paystack refuses a duplicate,
 * so a retry after a timeout cannot pay twice. It is derived from the Payout row
 * created before this is called, which is the order that matters -- a transfer
 * initiated with no local record is money that left with nothing pointing at it.
 */
export async function initiateTransfer(input: {
  recipientCode: string;
  amountCents: number;
  reference: string;
  reason: string;
  currency?: string;
}): Promise<TransferOutcome> {
  assertEnabled();
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error("A transfer must be a whole number of cents above zero.");
  }
  const data = await paystackRequest<Parameters<typeof readTransfer>[0]>("/transfer", {
    source: "balance",
    amount: input.amountCents,
    recipient: input.recipientCode,
    reference: input.reference,
    reason: input.reason.slice(0, 100),
    currency: input.currency ?? "ZAR",
  });
  return readTransfer(data);
}

/** Ask Paystack what actually happened, rather than believing a webhook alone. */
export async function verifyTransfer(reference: string): Promise<TransferOutcome> {
  assertEnabled();
  const data = await paystackRequest<Parameters<typeof readTransfer>[0]>(
    `/transfer/verify/${encodeURIComponent(reference)}`,
  );
  return readTransfer(data);
}

/**
 * What became of a transfer whose initiation never returned an answer.
 *
 * `paystackRequest` collapses every failure into one `PaystackError`: a flat
 * refusal, a 502, and the 15-second `AbortSignal.timeout` all arrive here
 * looking identical. They are not identical. A timeout can mean Paystack
 * accepted the transfer and the reply was lost -- the money is already moving.
 *
 * Treating that as "nothing was sent" is how one failure becomes two payments.
 * Reversing the row frees the balance AND releases the one-at-a-time guard, so
 * the operator retries; `beginTransferPayout` mints a NEW reference for the new
 * row; and the reference is exactly what the provider de-duplicates on, so its
 * idempotency never sees a duplicate and pays again. The first transfer's
 * webhook then lands on a row that is no longer PENDING and reconciles nothing.
 *
 * So ask rather than assume. Only `never-sent` may reverse a row. `unknown`
 * must leave it PENDING: a payout stuck in progress delays one payment, and
 * that is the cheap side of this mistake.
 */
 type TransferVerdict =
  | { outcome: "never-sent" }
  | { outcome: "sent"; transfer: TransferOutcome }
  | { outcome: "unknown"; reason: string };

/**
 * Does this failure prove the transfer never reached the provider?
 *
 * A 4xx is Paystack rejecting the request itself -- it read it, refused it, and
 * created nothing; "Insufficient balance" is the everyday one. 408 and 429 are
 * the exceptions: the first IS a timeout, and the second can arrive after the
 * work was already queued. A 5xx, a connection reset and our own 15-second
 * abort all leave the question open, because the transfer may have been
 * accepted and only the answer lost.
 *
 * Anything this returns false for must be asked about, never assumed.
 */
 function definitelyRefused(cause: unknown): boolean {
  // assertEnabled throws before a request is built, so nothing was sent.
  if (cause instanceof TransfersUnavailable) return true;
  if (!(cause instanceof PaystackError)) return false;
  if (cause.status === 408 || cause.status === 429) return false;
  return cause.status >= 400 && cause.status < 500;
}

export async function transferVerdict(reference: string, cause?: unknown): Promise<TransferVerdict> {
  if (cause !== undefined && definitelyRefused(cause)) return { outcome: "never-sent" };
  try {
    return { outcome: "sent", transfer: await verifyTransfer(reference) };
  } catch (err) {
    // 404 is the provider stating, definitively, that this reference never
    // became a transfer. That -- and only that -- makes a reversal safe.
    if (err instanceof PaystackError && err.status === 404) return { outcome: "never-sent" };
    if (err instanceof TransfersUnavailable) {
      // assertEnabled throws before any request is made, so nothing was sent.
      return { outcome: "never-sent" };
    }
    return {
      outcome: "unknown",
      reason: err instanceof PaystackError
        ? `the provider answered ${err.status}`
        : "the provider could not be reached",
    };
  }
}

/**
 * How a provider status maps onto what the platform records.
 *
 * Anything unrecognised stays PENDING rather than becoming either answer. A
 * status this code has not seen must not silently mean "paid", and must not
 * silently mean "failed" either -- one loses money and the other pays twice.
 */
export function payoutStatusFor(providerStatus: string): "PENDING" | "RECORDED" | "REVERSED" {
  switch (providerStatus.toLowerCase()) {
    case "success":
      return "RECORDED";
    case "failed":
    case "reversed":
    case "abandoned":
      return "REVERSED";
    default:
      return "PENDING";
  }
}

/**
 * A transfer event from the provider's webhook.
 *
 * The payload's own status is deliberately NOT believed. The signature proves
 * the event came from Paystack, but the amount of care that question deserves is
 * different when the answer decides whether a merchant has been paid, so the
 * reference is taken from the event and the outcome is fetched from the API --
 * exactly as the charge path already does. A webhook that arrives twice, out of
 * order, or replayed therefore cannot record a payment that Paystack does not
 * agree happened.
 *
 * Returns the reference and the status to record, or null when the event is not
 * about a transfer this platform started.
 */
export async function readTransferEvent(event: { event?: string; data?: Record<string, unknown> }) {
  if (typeof event.event !== "string" || !event.event.startsWith("transfer.")) return null;
  const reference = event.data?.reference;
  if (typeof reference !== "string" || !reference.startsWith("nowww-payout-")) return null;

  const confirmed = await verifyTransfer(reference);
  return {
    reference,
    status: payoutStatusFor(confirmed.status),
    transferCode: confirmed.transferCode || null,
    providerStatus: confirmed.status,
    amountCents: confirmed.amountCents,
  };
}

/**
 * Finish a transfer the provider is holding for a one-time pin.
 *
 * THE PIN IS NEVER STORED AND NEVER LOGGED. It is a second factor: writing it
 * down anywhere the secret key already lives would make it the same factor.
 * It exists in this process for one request, like the account number in
 * createRecipient, and for the same reason this file carries no log line.
 *
 * Keeping Transfers OTP switched on is a real choice, not a misconfiguration --
 * it is what stops a leaked key emptying the balance on its own. So this path
 * is supported properly rather than treated as something to work around.
 */
export async function finalizeTransfer(transferCode: string, otp: string): Promise<TransferOutcome> {
  assertEnabled();
  if (!/^[0-9]{4,10}$/.test(otp.trim())) {
    throw new Error("A one-time pin is 4 to 10 digits.");
  }
  const data = await paystackRequest<Parameters<typeof readTransfer>[0]>("/transfer/finalize_transfer", {
    transfer_code: transferCode,
    otp: otp.trim(),
  });
  return readTransfer(data);
}

/** Send the pin again, for the one that arrived too late or not at all. */
export async function resendTransferOtp(transferCode: string): Promise<void> {
  assertEnabled();
  await paystackRequest<unknown>("/transfer/resend_otp", {
    transfer_code: transferCode,
    reason: "resend_otp",
  });
}
