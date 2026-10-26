/**
 * Pure, client-safe validation for a saved Base USDC checkout.
 * Wallet signing must never depend on a loosely typed JSON API payload.
 * This routine does not sign, settle, mutate booking state, or load secrets.
 */
export const MAINNET_X402_NETWORK = "eip155:8453";
export const MAINNET_X402_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const ATOMIC = /^[1-9][0-9]{0,77}$/;
const obj = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export type MainnetRequirements = {
  scheme: "exact"; network: typeof MAINNET_X402_NETWORK; asset: typeof MAINNET_X402_USDC;
  amount: string; payTo: string; maxTimeoutSeconds: number;
  extra: { name: "USD Coin"; version: "2"; assetTransferMethod: "eip3009"; paymentFlow: "upfront" };
};
export type MainnetAttempt = {
  id: string; status: string; amountCents: number; amountAtomic: string; nonce: string;
  receiver: string; network: string; asset: string; expiresAt: string; transaction: string | null;
  requirements: MainnetRequirements;
  required: {
    x402Version: 2; resource: { url: string; description: string; mimeType: string };
    accepts: MainnetRequirements[];
  };
};
export type MainnetSnapshot = {
  bookingId: string; bookingStatus: string; available: boolean;
  provider: string | null; attempt: MainnetAttempt | null;
};

function validRequirements(raw: unknown, attempt: Record<string, unknown>): raw is MainnetRequirements {
  if (!obj(raw) || !obj(raw.extra)) return false;
  const extra = raw.extra;
  return raw.scheme === "exact" && raw.network === MAINNET_X402_NETWORK &&
    raw.asset === MAINNET_X402_USDC && raw.amount === attempt.amountAtomic &&
    typeof raw.payTo === "string" && typeof attempt.receiver === "string" &&
    raw.payTo.toLowerCase() === attempt.receiver.toLowerCase() &&
    Number.isSafeInteger(raw.maxTimeoutSeconds) &&
    (raw.maxTimeoutSeconds as number) > 0 && (raw.maxTimeoutSeconds as number) <= 300 &&
    extra.name === "USD Coin" && extra.version === "2" &&
    extra.assetTransferMethod === "eip3009" && extra.paymentFlow === "upfront";
}
const fail = (message: string): never => { throw new Error(message); };
/** Required server 402 challenge and the final wallet review MUST describe the same money movement. */
export function assertMainnetCheckoutSnapshot(
  raw: unknown, bookingId: string, expectedOrigin: string,
): MainnetSnapshot {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(bookingId) || !obj(raw) ||
      raw.bookingId !== bookingId || typeof raw.available !== "boolean" ||
      typeof raw.bookingStatus !== "string" ||
      !(raw.provider === null || typeof raw.provider === "string") ||
      !(raw.attempt === null || obj(raw.attempt)))
    return fail("Order payment identity changed. Read the original checkout status.");
  if (raw.attempt === null) return raw as unknown as MainnetSnapshot;
  const a = raw.attempt;
  if (raw.provider !== "x402-mainnet" || typeof a.id !== "string" || !a.id ||
      typeof a.status !== "string" ||
      !["PREPARED", "VERIFYING", "SETTLING", "UNKNOWN", "SETTLED", "PAID", "REJECTED"].includes(a.status) ||
      typeof a.nonce !== "string" || !HASH.test(a.nonce) ||
      typeof a.receiver !== "string" || !ADDRESS.test(a.receiver) ||
      /^0x0{40}$/i.test(a.receiver) ||
      a.network !== MAINNET_X402_NETWORK || a.asset !== MAINNET_X402_USDC ||
      !Number.isSafeInteger(a.amountCents) || (a.amountCents as number) < 100 ||
      typeof a.amountAtomic !== "string" || !ATOMIC.test(a.amountAtomic) ||
      typeof a.expiresAt !== "string" || !Number.isFinite(Date.parse(a.expiresAt)) ||
      !(a.transaction === null || typeof a.transaction === "string" && HASH.test(a.transaction)) ||
      !validRequirements(a.requirements, a) || !obj(a.required) ||
      a.required.x402Version !== 2 || !obj(a.required.resource) ||
      typeof a.required.resource.url !== "string" ||
      !Array.isArray(a.required.accepts) || a.required.accepts.length !== 1 ||
      !validRequirements(a.required.accepts[0], a))
    return fail("Unverified Base USDC amount, wallet or payment terms. Do not sign.");
  // The resource must be the exact NOWWW payment API for the same authenticated booking.
  let resource: URL;
  try { resource = new URL(a.required.resource.url as string); }
  catch { return fail("Mainnet payment resource is invalid."); }
  if (resource.origin !== expectedOrigin || resource.protocol !== "https:" ||
      resource.pathname !== "/api/checkout/x402/mainnet" ||
      resource.searchParams.size !== 1 || resource.searchParams.get("bookingId") !== bookingId ||
      resource.username || resource.password || resource.hash)
    return fail("Mainnet payment resource is not the original NOWWW checkout.");
  return raw as unknown as MainnetSnapshot;
}
