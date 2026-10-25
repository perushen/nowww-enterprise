import "server-only";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { X402_MAINNET_NETWORK } from "@/lib/x402-mainnet-readiness";

export class FacilitatorUncertain extends Error {
  constructor(message = "Settlement outcome is uncertain. Reconcile the original authorization before any further action.") {
    super(message); this.name = "FacilitatorUncertain";
  }
}
const OBJECT = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const HASH = /^0x[0-9a-fA-F]{64}$/;
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

/** Server-only, allowlisted production endpoint; never supplied by the browser. */
export function facilitatorSettings(env: Readonly<Record<string, string | undefined>> = process.env) {
  const raw = env.NOWWW_X402_MAINNET_FACILITATOR_URL;
  const allowedHost = env.NOWWW_X402_MAINNET_FACILITATOR_HOST;
  if (!raw || !allowedHost || !HOST.test(allowedHost)) throw new Error("Production facilitator is not approved.");
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.hostname.toLowerCase() !== allowedHost.toLowerCase() ||
      url.username || url.password || url.search || url.hash || url.port || url.pathname === "/")
    throw new Error("Production facilitator endpoint is invalid.");
  // e.g. https://provider.example/facilitator; no constructed user-controlled URL.
  const token = env.NOWWW_X402_MAINNET_FACILITATOR_TOKEN;
  return { base: url.href.replace(/\/$/, ""), token: token || null };
}
async function callFacilitator(
  config: ReturnType<typeof facilitatorSettings>,
  path: "/supported" | "/verify" | "/settle",
  data?: unknown,
  fetcher: typeof fetch = fetch,
) {
  const timeout = AbortSignal.timeout(path === "/settle" ? 20000 : 10000);
  const res = await fetcher(config.base + path, {
    method: path === "/supported" ? "GET" : "POST",
    headers: {
      accept: "application/json",
      ...(data !== undefined ? { "content-type": "application/json" } : {}),
      ...(config.token ? { authorization: "Bearer " + config.token } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    signal: timeout,
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Facilitator did not return an accepted response.");
  const raw: unknown = await res.json();
  if (!OBJECT(raw)) throw new Error("Malformed facilitator response.");
  return raw;
}
export async function assertSupportedProductionRail(
  config: ReturnType<typeof facilitatorSettings>,
  fetcher: typeof fetch = fetch,
) {
  const raw = await callFacilitator(config, "/supported", undefined, fetcher);
  if (!Array.isArray(raw.kinds) || !raw.kinds.some(kind =>
    OBJECT(kind) && kind.x402Version === 2 && kind.scheme === "exact" && kind.network === X402_MAINNET_NETWORK))
    throw new Error("Facilitator does not advertise Base mainnet x402 v2 exact.");
}
export type SubmittedX402 = { payload: PaymentPayload; requirements: PaymentRequirements };
const request = (x: SubmittedX402) => ({ x402Version: 2, paymentPayload: x.payload, paymentRequirements: x.requirements });
export async function verifyProductionAuthorization(
  config: ReturnType<typeof facilitatorSettings>, x: SubmittedX402, payer: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (x.requirements.network !== X402_MAINNET_NETWORK || x.requirements.scheme !== "exact")
    throw new Error("Original Base mainnet payment requirements mismatch.");
  const raw = await callFacilitator(config, "/verify", request(x), fetcher);
  if (raw.isValid !== true || typeof raw.payer !== "string" || raw.payer.toLowerCase() !== payer.toLowerCase())
    throw new Error("The production facilitator rejected the signed authorization.");
}
/**
 * Never retry a failed/timeout settlement request. Any response or transport
 * ambiguity after calling /settle leaves the original attempt in UNKNOWN.
 * An RPC receipt is independently required before accounting.
 */
export async function settleProductionAuthorization(
  config: ReturnType<typeof facilitatorSettings>, x: SubmittedX402, payer: string,
  fetcher: typeof fetch = fetch,
): Promise<{ transaction: string; network: typeof X402_MAINNET_NETWORK; payer: string; amount: string }> {
  let raw: Record<string, unknown>;
  try {
    raw = await callFacilitator(config, "/settle", request(x), fetcher);
  } catch { throw new FacilitatorUncertain(); }
  if (raw.success !== true || raw.network !== X402_MAINNET_NETWORK || typeof raw.transaction !== "string" ||
      !HASH.test(raw.transaction) || typeof raw.payer !== "string" ||
      raw.payer.toLowerCase() !== payer.toLowerCase() ||
      raw.amount !== undefined && raw.amount !== x.requirements.amount) throw new FacilitatorUncertain();
  return { transaction: raw.transaction.toLowerCase(), network: X402_MAINNET_NETWORK,
    payer: payer.toLowerCase(), amount: x.requirements.amount };
}
