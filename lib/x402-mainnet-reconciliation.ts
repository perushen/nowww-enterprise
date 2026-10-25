/**
 * Pure, fail-closed mainnet receipt assessment. This DOES NOT send funds, mutate
 * payment state, or attest that any external receipt has been independently
 * obtained. A trusted chain RPC adapter and persisted matching intent are
 * mandatory before callers may use its result in accounting.
 */
import { X402_MAINNET_NETWORK, X402_MAINNET_USDC } from "./x402-mainnet-readiness";

export type MainnetPaymentIntent = Readonly<{
  bookingId: string;
  amountAtomic: bigint;
  recipient: string;
  payer: string;
  chainId: 8453;
  token: typeof X402_MAINNET_USDC;
  authorizationNonce: string;
}>;

export type MainnetTransferEvidence = Readonly<{
  chainId: number;
  transactionHash: string;
  blockHash: string;
  blockNumber: bigint;
  transactionStatus: "success" | "reverted" | "unknown";
  confirmations: bigint;
  token: string;
  recipient: string;
  sender: string;
  amountAtomic: bigint;
  authorizationNonce: string | null;
  // A separate audited verifier must populate this after checking chain logs
  // and the EIP-3009 authorization against authoritative settlement records.
  externallyVerified: boolean;
}>;

export type MainnetAssessment =
  | { result: "MATCHED"; transactionHash: string; blockNumber: bigint }
  | { result: "REJECTED" | "UNKNOWN"; reason: string };

const hexAddress = /^0x[a-fA-F0-9]{40}$/;
const hex32 = /^0x[a-fA-F0-9]{64}$/;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Never promote client supplied evidence directly to a paid booking. */
export function assessMainnetTransfer(intent: MainnetPaymentIntent, evidence: MainnetTransferEvidence, minimumConfirmations = 12n): MainnetAssessment {
  if (!Number.isSafeInteger(evidence.chainId) || evidence.chainId !== intent.chainId ||
      intent.chainId !== 8453 || intent.token !== X402_MAINNET_USDC ||
      !hexAddress.test(intent.recipient) || !hexAddress.test(intent.payer) ||
      !hex32.test(intent.authorizationNonce) || intent.amountAtomic <= 0n ||
      !hex32.test(evidence.transactionHash) || !hex32.test(evidence.blockHash) ||
      evidence.blockNumber <= 0n || evidence.confirmations < 0n || minimumConfirmations < 1n) {
    return { result: "REJECTED", reason: "Invalid or inconsistent payment identity." };
  }
  if (!evidence.externallyVerified) return { result: "UNKNOWN", reason: "No independently verified chain receipt." };
  if (evidence.transactionStatus === "unknown") return { result: "UNKNOWN", reason: "Transaction is not final." };
  if (evidence.transactionStatus === "reverted") return { result: "REJECTED", reason: "Transaction reverted." };
  if (evidence.confirmations < minimumConfirmations) return { result: "UNKNOWN", reason: "Awaiting sufficient confirmations." };
  if (!same(evidence.token, intent.token) ||
      !same(evidence.recipient, intent.recipient) ||
      !same(evidence.sender, intent.payer) ||
      evidence.amountAtomic !== intent.amountAtomic ||
      evidence.authorizationNonce === null ||
      !same(evidence.authorizationNonce, intent.authorizationNonce)) {
    return { result: "REJECTED", reason: "Onchain transfer does not match the original authorized payment." };
  }
  return { result: "MATCHED", transactionHash: evidence.transactionHash, blockNumber: evidence.blockNumber };
}

/** Mainnet accounting stays closed regardless of matching receipt evidence. */
export function mayPostMainnetPaymentToLedger(): false { return false; }

export const MAINNET_RECEIPT_NETWORK = X402_MAINNET_NETWORK;
