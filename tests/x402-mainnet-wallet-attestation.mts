import assert from "node:assert/strict";
import test from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { ownershipChallengeMessage, verifyTreasuryWalletControl } from "../lib/x402-mainnet-wallet-attestation";
const wallet = privateKeyToAccount(("0x" + "31".repeat(32)) as `0x${string}`);
const now = new Date("2026-10-25T12:00:00Z");
const origin = "https://staging.example.test";
const challenge = { wallet: wallet.address, nonce: "0x" + "ab".repeat(32),
  appOrigin: origin, issuedAt: "2026-10-25T11:59:00Z", expiresAt: "2026-10-25T12:30:00Z" };
test("wallet control can be cryptographically proven without transfer", async () => {
 const signature = await wallet.signMessage({ message: ownershipChallengeMessage(challenge) });
 assert.equal(await verifyTreasuryWalletControl(challenge,signature,wallet.address,origin,now),true);
 assert.equal(await verifyTreasuryWalletControl(challenge,signature,wallet.address,"https://evil.test",now),false);
 assert.equal(await verifyTreasuryWalletControl({ ...challenge,nonce:"0x"+"cd".repeat(32) },signature,wallet.address,origin,now),false);
 assert.equal(await verifyTreasuryWalletControl(challenge,signature,wallet.address,origin,new Date("2026-10-26T12:00:00Z")),false);
});
