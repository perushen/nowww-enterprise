import assert from "node:assert/strict";
import test from "node:test";
import { inspectBaseUSDCReceipt, mainnetAuthorizationScanRanges, findOriginalBaseUSDCSettlementByNonce } from "../lib/x402-mainnet-rpc";
import { X402_MAINNET_USDC } from "../lib/x402-mainnet-readiness";
import type { MainnetPaymentIntent } from "../lib/x402-mainnet-reconciliation";

const intent: MainnetPaymentIntent = {
  bookingId: "original-booking",
  chainId: 8453,
  token: X402_MAINNET_USDC,
  payer: "0x1111111111111111111111111111111111111111",
  recipient: "0x2222222222222222222222222222222222222222",
  amountAtomic: 1000000n,
  authorizationNonce: "0x" + "aa".repeat(32),
};
test("read-only verifier rejects malformed transaction references before RPC", async () => {
  assert.equal((await inspectBaseUSDCReceipt(intent, "wrong", "https://example.invalid")).result, "REJECTED");
});
test("read-only verifier refuses insecure and missing RPC without network calls", async () => {
  const hash = "0x" + "bb".repeat(32);
  for (const url of ["", "http://example.invalid", "https://person:pass@example.invalid", "https://example.invalid/#frag"]) {
    assert.equal((await inspectBaseUSDCReceipt(intent, hash, url)).result, "UNKNOWN");
  }
});
test("read-only verifier refuses zero-confirmation acceptance", async () => {
  assert.equal((await inspectBaseUSDCReceipt(intent, "0x" + "bb".repeat(32), "https://example.invalid", 0n)).result, "REJECTED");
});

test("lost facilitator hash recovery scans bounded, non-overlapping canonical windows", () => {
  const windows = mainnetAuthorizationScanRanges(2501n, 2500n, 1000n);
  assert.deepEqual(windows, [
    { fromBlock: 1502n, toBlock: 2501n },
    { fromBlock: 502n, toBlock: 1501n },
    { fromBlock: 2n, toBlock: 501n },
  ]);
  assert.deepEqual(mainnetAuthorizationScanRanges(4n, 100n, 20n),
    [{fromBlock: 0n, toBlock: 4n}]);
  assert.throws(() => mainnetAuthorizationScanRanges(1n, 12001n));
  assert.throws(() => mainnetAuthorizationScanRanges(1n, 100n, 3000n));
});
test("never scan settlement nonce on insecure or missing RPC", async () => {
  for (const rpc of ["", "http://rpc.example.invalid", "https://user:secret@rpc.example.invalid"]) {
    const found = await findOriginalBaseUSDCSettlementByNonce(intent, rpc);
    assert.equal(found.result, "UNKNOWN");
  }
});
