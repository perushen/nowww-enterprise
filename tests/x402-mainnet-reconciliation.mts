import assert from "node:assert/strict";
import test from "node:test";
import { assessMainnetTransfer, mayPostMainnetPaymentToLedger, type MainnetPaymentIntent, type MainnetTransferEvidence } from "../lib/x402-mainnet-reconciliation";
import { X402_MAINNET_USDC } from "../lib/x402-mainnet-readiness";

const intent: MainnetPaymentIntent = {
  bookingId: "book-a", amountAtomic: 1250000n,
  recipient: "0x1111111111111111111111111111111111111111",
  payer: "0x2222222222222222222222222222222222222222",
  chainId: 8453, token: X402_MAINNET_USDC,
  authorizationNonce: "0x" + "ab".repeat(32),
};
const receipt: MainnetTransferEvidence = {
  chainId: 8453,
  transactionHash: "0x" + "cd".repeat(32),
  blockHash: "0x" + "ef".repeat(32),
  blockNumber: 123n, transactionStatus: "success", confirmations: 12n,
  token: X402_MAINNET_USDC, recipient: intent.recipient,
  sender: intent.payer, amountAtomic: intent.amountAtomic,
  authorizationNonce: intent.authorizationNonce,
  externallyVerified: true,
};
test("receipt assessment requires independent verification and never posts money", () => {
  assert.equal(assessMainnetTransfer(intent, { ...receipt, externallyVerified: false }).result, "UNKNOWN");
  assert.equal(assessMainnetTransfer(intent, receipt).result, "MATCHED");
  assert.equal(mayPostMainnetPaymentToLedger(), false);
});
test("chain, token, payer, recipient, exact amount and nonce mismatch fail closed", () => {
  for (const change of [
    { chainId: 84532 }, { token: "0x3333333333333333333333333333333333333333" },
    { sender: "0x3333333333333333333333333333333333333333" },
    { recipient: "0x3333333333333333333333333333333333333333" },
    { amountAtomic: 1n }, { authorizationNonce: "0x" + "00".repeat(32) },
    { transactionStatus: "reverted" as const },
  ]) assert.equal(assessMainnetTransfer(intent, { ...receipt, ...change }).result, "REJECTED");
});
test("unconfirmed, uncertain or forged chain evidence cannot become paid", () => {
  assert.equal(assessMainnetTransfer(intent, { ...receipt, confirmations: 11n }).result, "UNKNOWN");
  assert.equal(assessMainnetTransfer(intent, { ...receipt, transactionStatus: "unknown" }).result, "UNKNOWN");
  assert.equal(assessMainnetTransfer(intent, { ...receipt, transactionHash: "bad" }).result, "REJECTED");
  assert.equal(assessMainnetTransfer(intent, { ...receipt, authorizationNonce: null }).result, "REJECTED");
});
