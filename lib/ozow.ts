import crypto from "node:crypto";
import { appUrl } from "@/lib/env";

/**
 * Ozow Instant EFT (https://ozow.com)
 * Form POST to https://pay.ozow.com with SHA512 HashCheck.
 *
 * Env:
 *  OZOW_SITE_CODE
 *  OZOW_PRIVATE_KEY
 *  OZOW_API_KEY (optional, for status API)
 *  OZOW_IS_TEST=true|false
 */

export function hasOzow() {
  return Boolean(
    process.env.OZOW_SITE_CODE?.trim() &&
      process.env.OZOW_PRIVATE_KEY?.trim(),
  );
}

export function ozowIsTest() {
  const v = (process.env.OZOW_IS_TEST ?? "true").toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

/** Official Ozow HashCheck: concatenate fields in this order + private key → SHA512 hex */
export function ozowHashCheck(fields: {
  siteCode: string;
  countryCode: string;
  currencyCode: string;
  amount: string;
  transactionReference: string;
  bankReference: string;
  cancelUrl: string;
  errorUrl: string;
  successUrl: string;
  notifyUrl: string;
  isTest: string;
  privateKey: string;
}) {
  const raw =
    fields.siteCode +
    fields.countryCode +
    fields.currencyCode +
    fields.amount +
    fields.transactionReference +
    fields.bankReference +
    fields.cancelUrl +
    fields.errorUrl +
    fields.successUrl +
    fields.notifyUrl +
    fields.isTest +
    fields.privateKey;

  return crypto.createHash("sha512").update(raw, "utf8").digest("hex");
}

/** Format ZAR amount for Ozow (2 decimal places, no thousands separators) */
export function formatOzowAmount(total: number) {
  return total.toFixed(2);
}

export type OzowPaymentForm = {
  action: string;
  method: "POST";
  fields: Record<string, string>;
};

/**
 * Build form fields for redirect/POST to Ozow hosted pay page.
 * transactionReference must be unique per payment attempt.
 */
export function buildOzowPaymentForm(opts: {
  amount: number;
  transactionReference: string;
  bankReference?: string;
  customer?: string;
}) {
  const siteCode = process.env.OZOW_SITE_CODE?.trim();
  const privateKey = process.env.OZOW_PRIVATE_KEY?.trim();
  if (!siteCode || !privateKey) {
    throw new Error("Ozow is not configured (OZOW_SITE_CODE / OZOW_PRIVATE_KEY)");
  }

  const base = appUrl();
  const countryCode = "ZA";
  const currencyCode = "ZAR";
  const amount = formatOzowAmount(opts.amount);
  const transactionReference = opts.transactionReference.slice(0, 50);
  const bankReference = (opts.bankReference || "nowww").slice(0, 20);
  const cancelUrl = `${base}/orders?cancelled=1&provider=ozow`;
  const errorUrl = `${base}/orders?error=1&provider=ozow`;
  const successUrl = `${base}/checkout/success?provider=ozow&ref=${encodeURIComponent(transactionReference)}`;
  const notifyUrl = `${base}/api/webhooks/ozow`;
  const isTest = ozowIsTest() ? "true" : "false";

  const hashCheck = ozowHashCheck({
    siteCode,
    countryCode,
    currencyCode,
    amount,
    transactionReference,
    bankReference,
    cancelUrl,
    errorUrl,
    successUrl,
    notifyUrl,
    isTest,
    privateKey,
  });

  const fields: Record<string, string> = {
    SiteCode: siteCode,
    CountryCode: countryCode,
    CurrencyCode: currencyCode,
    Amount: amount,
    TransactionReference: transactionReference,
    BankReference: bankReference,
    CancelUrl: cancelUrl,
    ErrorUrl: errorUrl,
    SuccessUrl: successUrl,
    NotifyUrl: notifyUrl,
    IsTest: isTest,
    HashCheck: hashCheck,
  };

  if (opts.customer) {
    fields.Customer = opts.customer.slice(0, 100);
  }

  return {
    action: "https://pay.ozow.com",
    method: "POST" as const,
    fields,
  };
}

/**
 * Verify Ozow notify HashCheck.
 * Common notify fields: SiteCode, TransactionId, TransactionReference, Amount,
 * Status, Optional1-5, CurrencyCode, IsTest, StatusMessage, Hash
 */
export function verifyOzowNotifyHash(payload: Record<string, string>) {
  const privateKey = process.env.OZOW_PRIVATE_KEY?.trim();
  if (!privateKey) return false;

  // Ozow notify hash: ordered values before Hash + private key (per classic docs)
  const orderedKeys = [
    "SiteCode",
    "TransactionId",
    "TransactionReference",
    "Amount",
    "Status",
    "Optional1",
    "Optional2",
    "Optional3",
    "Optional4",
    "Optional5",
    "CurrencyCode",
    "IsTest",
    "StatusMessage",
  ];

  const raw =
    orderedKeys.map((k) => payload[k] ?? "").join("") + privateKey;
  const expected = crypto
    .createHash("sha512")
    .update(raw, "utf8")
    .digest("hex")
    .toLowerCase();

  const received = (payload.Hash ?? payload.HashCheck ?? "").toLowerCase();
  if (!received) return false;
  return expected === received;
}

/** Optional status poll via Ozow API (requires API key) */
export async function fetchOzowTransactionStatus(
  transactionReference: string,
) {
  const apiKey = process.env.OZOW_API_KEY?.trim();
  const siteCode = process.env.OZOW_SITE_CODE?.trim();
  if (!apiKey || !siteCode) return null;

  const url = new URL("https://api.ozow.com/GetTransactionByReference");
  url.searchParams.set("siteCode", siteCode);
  url.searchParams.set("transactionReference", transactionReference);
  url.searchParams.set("isTest", ozowIsTest() ? "true" : "false");

  const res = await fetch(url.toString(), {
    headers: {
      ApiKey: apiKey,
      Accept: "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ozow status failed: ${res.status} ${text}`);
  }
  return res.json();
}
