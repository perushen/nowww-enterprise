import assert from "node:assert/strict";
import test from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { validateMainnetAuthorization } from "../lib/x402-mainnet-authorization";
import { X402_MAINNET_USDC } from "../lib/x402-mainnet-readiness";

const payer = privateKeyToAccount(("0x" + "12".repeat(32)) as `0x${string}`);
const receiver = "0x2222222222222222222222222222222222222222";
const nonce = "0x" + "ab".repeat(32);
const intent = {
  bookingId: "booking-1", amountAtomic: 1200000n,
  recipient: receiver, payer: payer.address, chainId: 8453 as const,
  token: X402_MAINNET_USDC, authorizationNonce: nonce,
};
const exp = 2_100_000_000n;
const authorization = {
  from: payer.address, to: receiver, value: "1200000",
  validAfter: "0", validBefore: exp.toString(), nonce,
};
async function sign() {
  return payer.signTypedData({
    domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: X402_MAINNET_USDC },
    types: { TransferWithAuthorization: [
      { name: "from", type: "address" }, { name: "to", type: "address" },
      { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
    ] }, primaryType: "TransferWithAuthorization",
    message: { from: payer.address, to: receiver as `0x${string}`,
      value: 1200000n, validAfter: 0n, validBefore: exp, nonce: nonce as `0x${string}` },
  });
}
test("real locally signed EIP-3009 Base authorization matches exact saved intent", async () => {
  const signature = await sign();
  const checked = await validateMainnetAuthorization(intent, authorization, signature, exp, 2_000_000_000n);
  assert.equal(checked.payer, payer.address.toLowerCase());
});
test("tampered recipient/amount/nonce and expired signature cannot authorize", async () => {
  const signature = await sign();
  for (const patch of [
    { to: "0x3333333333333333333333333333333333333333" },
    { value: "1000000" }, { nonce: "0x" + "00".repeat(32) },
  ]) await assert.rejects(validateMainnetAuthorization(intent, { ...authorization, ...patch }, signature, exp, 2_000_000_000n));
  await assert.rejects(validateMainnetAuthorization(intent, authorization, signature, exp, exp));
});
