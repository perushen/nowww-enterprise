/**
 * Shared, fail-closed interpretation of authenticated x402 checkout status.
 * No client can mark a payment paid from a wallet signature, HTTP 402,
 * facilitator acceptance, or unverified transaction hash.
 */
export type X402SettlementMode = "x402" | "x402-mainnet";
export type X402ReadResult = "paid" | "pending";
export function x402ReadStatus(raw: unknown, bookingId: string, mode: X402SettlementMode): X402ReadResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
      typeof bookingId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(bookingId))
    throw new Error("Original x402 payment status could not be verified.");
  const r = raw as Record<string, unknown>;
  if (r.bookingId !== bookingId) throw new Error("Payment status belongs to a different order.");
  if (!(r.attempt === null || r.attempt && typeof r.attempt === "object" && !Array.isArray(r.attempt)))
    throw new Error("Original payment attempt is malformed.");
  const a = r.attempt as Record<string, unknown> | null;
  if (a && (typeof a.status !== "string" || ![
    "PREPARED","VERIFYING","SETTLING","UNKNOWN","SETTLED","PAID","REJECTED",
  ].includes(a.status))) throw new Error("Original payment state cannot be verified.");
  if (mode === "x402-mainnet") {
    if (typeof r.bookingStatus !== "string" || typeof r.available !== "boolean" ||
        (r.provider !== "x402-mainnet" && a !== null))
      throw new Error("Mainnet settlement and booking ownership could not be verified.");
    return r.bookingStatus === "PAID" && a?.status === "PAID" ? "paid" : "pending";
  }
  if (r.mode !== "test" || r.currency !== "ZAR")
    throw new Error("Test payment status came from an unexpected network.");
  return a?.status === "PAID" ? "paid" : "pending";
}
