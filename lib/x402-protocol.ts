import { createHash } from "node:crypto";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { PaymentPayloadV2Schema, PaymentRequiredV2Schema } from "@x402/core/schemas";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import { recoverTypedDataAddress } from "viem";
import { X402_ASSET, X402_NETWORK, x402AtomicAmount, type X402Config } from "@/lib/x402-config";

export function canonicalX402(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalX402).join(",")}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalX402((value as Record<string, unknown>)[key])}`).join(",")}}`;
}
export const x402Digest = (value: unknown) => createHash("sha256").update(canonicalX402(value)).digest("hex");
const fail = (): never => { throw new Error("The signed test payment does not match this review."); };
export type X402Terms = {
  required: PaymentRequired;
  requirements: PaymentRequirements;
  amountCents: number;
  atomicAmount: string;
  expiresAt: string;
  nonce: string;
  rate: X402Config["rate"];
};

export function preparePaymentRequired(input: { resourceUrl: string; amountCents: number; nonce: string; expiresAt: Date }, config: X402Config, now = new Date()): X402Terms {
  const resource = new URL(input.resourceUrl);
  if (resource.origin !== config.origin || resource.pathname !== "/api/checkout/x402" || !/^0x[0-9a-f]{64}$/.test(input.nonce)) throw new Error("Invalid test payment review.");
  const expiry = Math.floor(Math.min(input.expiresAt.getTime(), Date.parse(config.rate.expiresAt), now.getTime() + 120_000) / 1000) * 1000;
  const timeout = Math.floor((expiry - now.getTime()) / 1000);
  if (timeout < 5 || timeout > 120) throw new Error("The test payment review has expired.");
  const atomicAmount = x402AtomicAmount(input.amountCents, config.rate);
  const requirements: PaymentRequirements = { scheme: "exact", network: X402_NETWORK, amount: atomicAmount, asset: X402_ASSET, payTo: config.payTo, maxTimeoutSeconds: timeout, extra: { name: "USDC", version: "2", assetTransferMethod: "eip3009", paymentFlow: "upfront" } };
  const required: PaymentRequired = { x402Version: 2, resource: { url: resource.href, description: "NOWWW test crypto payment — no real money", mimeType: "application/json" }, accepts: [requirements] };
  PaymentRequiredV2Schema.parse(required);
  return { required, requirements, amountCents: input.amountCents, atomicAmount, expiresAt: new Date(expiry).toISOString(), nonce: input.nonce, rate: config.rate };
}

/** Revalidate persisted private terms before trusting them during recovery. */
export function readX402Terms(raw: unknown): X402Terms {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail();
  const t = raw as X402Terms;
  const required = PaymentRequiredV2Schema.parse(t.required);
  const requirement = t.requirements;
  if (required.x402Version !== 2 || required.accepts.length !== 1 || canonicalX402(required.accepts[0]) !== canonicalX402(requirement) || requirement.scheme !== "exact" || requirement.network !== X402_NETWORK || requirement.asset !== X402_ASSET || !/^0x[0-9a-fA-F]{40}$/.test(requirement.payTo) || /^0x0{40}$/i.test(requirement.payTo) || !/^[1-9][0-9]*$/.test(t.atomicAmount) || requirement.amount !== t.atomicAmount || !Number.isSafeInteger(t.amountCents) || t.amountCents < 100 || !/^0x[0-9a-f]{64}$/.test(t.nonce) || !Number.isFinite(Date.parse(t.expiresAt)) || canonicalX402(requirement.extra) !== canonicalX402({ name: "USDC", version: "2", assetTransferMethod: "eip3009", paymentFlow: "upfront" }) || x402AtomicAmount(t.amountCents, t.rate) !== t.atomicAmount) return fail();
  return t;
}

export function decodeX402Header(header: string): unknown {
  if (!header || header.length > 12_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return fail();
  try { return JSON.parse(Buffer.from(header, "base64").toString("utf8")); } catch { return fail(); }
}
export type CheckedX402Payment = { payload: PaymentPayload; payer: string; nonce: string; proofDigest: string };
/** A broadcast reference is recovery evidence, never evidence that funds settled. */
export class X402UnknownSettlement extends Error {
  constructor(readonly evidence: { success: false; transaction: string; network: typeof X402_NETWORK; payer: string; errorReason: "settlement_pending" }) {
    super("The test payment transaction is unconfirmed. Check its original status before taking another payment action.");
    this.name = "X402UnknownSettlement";
  }
}
function pendingX402Evidence(raw: { errorReason?: string; transaction?: string; network?: string; payer?: string }, checked: CheckedX402Payment) {
  if (raw.errorReason === "settlement_pending" && raw.network === X402_NETWORK && typeof raw.transaction === "string" && /^0x[0-9a-fA-F]{64}$/.test(raw.transaction) && (raw.payer === undefined || typeof raw.payer === "string" && raw.payer.toLowerCase() === checked.payer)) return { success: false as const, transaction: raw.transaction.toLowerCase(), network: X402_NETWORK, payer: checked.payer, errorReason: "settlement_pending" as const };
  return null;
}
export async function validatePaymentPayload(raw: unknown, terms: X402Terms, now = new Date()): Promise<CheckedX402Payment> {
  const payload = PaymentPayloadV2Schema.parse(raw) as PaymentPayload;
  if (payload.x402Version !== 2 || canonicalX402(payload.resource) !== canonicalX402(terms.required.resource) || canonicalX402(payload.accepted) !== canonicalX402(terms.requirements) || payload.extensions && Object.keys(payload.extensions).length || Date.parse(terms.expiresAt) <= now.getTime()) return fail();
  const p = payload.payload as { signature?: unknown; authorization?: unknown };
  if (!p || Object.keys(p).sort().join(",") !== "authorization,signature" || typeof p.signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(p.signature) || !p.authorization || typeof p.authorization !== "object" || Array.isArray(p.authorization)) return fail();
  const a = p.authorization as Record<string, unknown>;
  if (Object.keys(a).sort().join(",") !== "from,nonce,to,validAfter,validBefore,value" || typeof a.from !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(a.from) || typeof a.to !== "string" || a.to.toLowerCase() !== terms.requirements.payTo.toLowerCase() || a.value !== terms.atomicAmount || a.validAfter !== "0" || a.validBefore !== String(Math.floor(Date.parse(terms.expiresAt) / 1000)) || a.nonce !== terms.nonce) return fail();
  let signer: string;
  try {
    signer = await recoverTypedDataAddress({ domain: { name: "USDC", version: "2", chainId: 84532, verifyingContract: X402_ASSET }, types: { TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] }, primaryType: "TransferWithAuthorization", message: { from: a.from as `0x${string}`, to: a.to as `0x${string}`, value: BigInt(terms.atomicAmount), validAfter: BigInt(0), validBefore: BigInt(a.validBefore as string), nonce: terms.nonce as `0x${string}` }, signature: p.signature as `0x${string}` });
  } catch { return fail(); }
  if (signer.toLowerCase() !== a.from.toLowerCase()) return fail();
  return { payload, payer: a.from.toLowerCase(), nonce: terms.nonce, proofDigest: x402Digest({ network: X402_NETWORK, asset: X402_ASSET.toLowerCase(), payer: a.from.toLowerCase(), nonce: terms.nonce, value: terms.atomicAmount, to: a.to.toLowerCase(), signature: p.signature.toLowerCase() }) };
}

/** No retry wrapper: a timeout after settle begins is an unknown money outcome. */
export async function verifyX402Payment(checked: CheckedX402Payment, terms: X402Terms, config: X402Config) {
  const result = await new HTTPFacilitatorClient({ url: config.facilitatorUrl, timeoutMs: config.timeoutMs }).verify(checked.payload, terms.requirements);
  return result.isValid === true && typeof result.payer === "string" && result.payer.toLowerCase() === checked.payer;
}
export function validateX402Settlement(raw: SettleResponse, checked: CheckedX402Payment, terms: X402Terms) {
  if (raw.success !== true || raw.network !== X402_NETWORK || !/^0x[0-9a-fA-F]{64}$/.test(raw.transaction) || typeof raw.payer !== "string" || raw.payer.toLowerCase() !== checked.payer || raw.amount !== undefined && raw.amount !== terms.atomicAmount) throw new Error("Test payment settlement is not confirmed. Check its original status before taking another action.");
  return { success: true as const, transaction: raw.transaction.toLowerCase(), network: X402_NETWORK, payer: checked.payer, amount: terms.atomicAmount };
}
export async function settleX402Payment(checked: CheckedX402Payment, terms: X402Terms, config: X402Config) {
  try {
    const result = await new HTTPFacilitatorClient({ url: config.facilitatorUrl, timeoutMs: config.timeoutMs }).settle(checked.payload, terms.requirements);
    const pending = pendingX402Evidence(result, checked);
    if (result.success === false && pending) throw new X402UnknownSettlement(pending);
    return validateX402Settlement(result, checked, terms);
  } catch (error) {
    // The SDK bundles distinct SettleError constructors in its CJS subpaths.
    // Validate only bounded recovery fields; this can never authorize settlement.
    if (error instanceof Error && error.name === "SettleError") {
      const pending = pendingX402Evidence(error as Error & { errorReason?: string; transaction?: string; network?: string; payer?: string }, checked);
      if (pending) throw new X402UnknownSettlement(pending);
    }
    throw error;
  }
}
