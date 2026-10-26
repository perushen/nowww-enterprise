/**
 * Read-only Base mainnet verification of one transaction. Never broadcasts
 * a transfer or marks any booking paid. Call only with a durable owner-scoped
 * server-side payment intent; NEVER accept an intent from a browser request.
 */
import { createPublicClient, decodeEventLog, http, type Hex } from "viem";
import { base } from "viem/chains";
import { assessMainnetTransfer, type MainnetPaymentIntent, type MainnetAssessment, type MainnetTransferEvidence } from "./x402-mainnet-reconciliation";

const TRANSFER = {
  type: "event", name: "Transfer",
  inputs: [{ indexed: true, name: "from", type: "address" }, { indexed: true, name: "to", type: "address" }, { indexed: false, name: "value", type: "uint256" }],
} as const;
const AUTH_USED = {
  type: "event", name: "AuthorizationUsed",
  inputs: [{ indexed: true, name: "authorizer", type: "address" }, { indexed: true, name: "nonce", type: "bytes32" }],
} as const;
const txHash = /^0x[0-9a-fA-F]{64}$/;
const address = /^0x[0-9a-fA-F]{40}$/;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A mismatched/unavailable RPC result is uncertain: never retry a transfer. */
export async function inspectBaseUSDCReceipt(
  intent: MainnetPaymentIntent,
  hash: string,
  rpcUrl: string,
  minimumConfirmations = 12n,
): Promise<MainnetAssessment> {
  if (!txHash.test(hash) || !address.test(intent.recipient) || !address.test(intent.payer) ||
      minimumConfirmations < 1n) return { result: "REJECTED", reason: "Invalid original payment reference." };
  if (!rpcUrl) return { result: "UNKNOWN", reason: "Approved Base RPC is not configured." };
  let endpoint: URL;
  try {
    endpoint = new URL(rpcUrl);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash) throw Error("invalid");
  } catch {
    return { result: "UNKNOWN", reason: "Approved secure Base RPC is not configured." };
  }
  // RPC URL must be pinned in the server environment and never built from request data.
  const client = createPublicClient({ chain: base, transport: http(endpoint.href, { timeout: 12000, retryCount: 0 }) });
  try {
    const [receipt, head, chainId] = await Promise.all([
      client.getTransactionReceipt({ hash: hash as Hex }),
      client.getBlockNumber(),
      client.getChainId(),
    ]);
    if (chainId !== 8453 || !receipt.blockHash || receipt.blockNumber > head ||
        !same(receipt.transactionHash, hash)) return { result: "UNKNOWN", reason: "Base RPC or transaction identity is inconsistent." };
    // Reorg check: a successful receipt must still belong to the canonical
    // block at that height, otherwise the transaction is not yet final.
    const canonicalBlock = await client.getBlock({ blockNumber: receipt.blockNumber });
    if (!same(canonicalBlock.hash, receipt.blockHash)) return { result: "UNKNOWN", reason: "Receipt block was reorganized; preserve the original payment." };
    const transfers: { from: string; to: string; value: bigint; position: number }[] = [];
    const auths: { authorizer: string; nonce: string; position: number }[] = [];
    for (const [position, log] of receipt.logs.entries()) {
      if (!same(log.address, intent.token)) continue;
      try {
        const event = decodeEventLog({ abi: [TRANSFER, AUTH_USED], data: log.data, topics: log.topics });
        if (event.eventName === "Transfer") transfers.push({ ...event.args, position });
        if (event.eventName === "AuthorizationUsed") auths.push({ ...event.args, position });
      } catch { /* Other USDC events are irrelevant. */ }
    }
    const matches = transfers.filter(t => same(t.from, intent.payer) &&
      same(t.to, intent.recipient) && t.value === intent.amountAtomic);
    const used = auths.filter(a => same(a.authorizer, intent.payer) &&
      same(a.nonce, intent.authorizationNonce));
    // Circle USDC's EIP-3009 emits AuthorizationUsed immediately before the
    // corresponding Transfer. Avoid pairing a different transfer and nonce
    // merely because they happened somewhere within the same bundled tx.
    const paired = matches.length === 1 && used.length === 1 &&
      matches[0].position === used[0].position + 1;
    if (!paired) return { result: "REJECTED", reason: "USDC transfer and authorization are not a unique paired settlement." };
    const evidence: MainnetTransferEvidence = {
      chainId, transactionHash: receipt.transactionHash,
      blockHash: receipt.blockHash, blockNumber: receipt.blockNumber,
      transactionStatus: receipt.status === "success" ? "success" : "reverted",
      confirmations: head - receipt.blockNumber + 1n,
      token: intent.token, recipient: intent.recipient, sender: intent.payer,
      amountAtomic: intent.amountAtomic, authorizationNonce: intent.authorizationNonce,
      externallyVerified: true,
    };
    return assessMainnetTransfer(intent, evidence, minimumConfirmations);
  } catch {
    return { result: "UNKNOWN", reason: "Chain receipt could not be independently verified. Preserve original payment state for reconciliation." };
  }
}

/**
 * Recovery for a settlement request that timed out before returning its tx
 * hash. Search ONLY the saved payer+nonce's AuthorizationUsed event on the
 * official Base USDC contract, in bounded historical blocks. Never broadcast
 * or call the facilitator, and never assume that "not found" means unpaid.
 * Search is deliberately a manual/admin diagnostic, not a public GET.
 */
export function mainnetAuthorizationScanRanges(head: bigint, lookback = 6000n, span = 1000n):
    readonly { fromBlock: bigint; toBlock: bigint }[] {
  if (head < 0n || lookback < 1n || lookback > 12000n || span < 1n || span > 2000n)
    throw new Error("Invalid bounded Base USDC authorization search.");
  const minimum = head >= lookback ? head - lookback + 1n : 0n;
  const windows: { fromBlock: bigint; toBlock: bigint }[] = [];
  let upper = head;
  for (;;) {
    const lower = upper - minimum >= span - 1n ? upper - span + 1n : minimum;
    windows.push({ fromBlock: lower, toBlock: upper });
    if (lower === minimum) break;
    upper = lower - 1n;
  }
  return windows;
}

export async function findOriginalBaseUSDCSettlementByNonce(
  intent: MainnetPaymentIntent,
  rpcUrl: string,
): Promise<{ result: "MATCHED"; transactionHash: string } |
           { result: "UNKNOWN"; reason: string }> {
  if (!address.test(intent.payer) || !address.test(intent.recipient) ||
      !txHash.test(intent.authorizationNonce) || intent.chainId !== 8453 ||
      !address.test(intent.token) || intent.amountAtomic <= 0n)
    return { result: "UNKNOWN", reason: "Original USDC payment identity is invalid." };
  let endpoint: URL;
  try {
    endpoint = new URL(rpcUrl);
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash)
      throw Error("bad rpc");
  } catch { return { result: "UNKNOWN", reason: "Approved Base RPC not configured." }; }
  const client = createPublicClient({
    chain: base, transport: http(endpoint.href, { timeout: 12000, retryCount: 0 }),
  });
  try {
    const [chainId, head] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
    if (chainId !== 8453) return { result: "UNKNOWN", reason: "Incorrect chain." };
    const confirmed: string[] = [];
    for (const range of mainnetAuthorizationScanRanges(head)) {
      const logs = await client.getLogs({
        address: intent.token as Hex,
        event: AUTH_USED,
        args: {
          authorizer: intent.payer as Hex,
          nonce: intent.authorizationNonce as Hex,
        },
        fromBlock: range.fromBlock, toBlock: range.toBlock,
      });
      for (const log of logs) {
        if (!log.transactionHash) continue;
        const result = await inspectBaseUSDCReceipt(intent, log.transactionHash, rpcUrl);
        if (result.result === "MATCHED") confirmed.push(log.transactionHash.toLowerCase());
        else if (result.result === "UNKNOWN") return { result: "UNKNOWN", reason: result.reason };
        else return { result: "UNKNOWN", reason: "Authorization event was not an exact original transfer." };
      }
      if (confirmed.length) break;
    }
    // A second matching authorization would indicate inconsistent evidence,
    // despite the token contract's one-use nonce. Fail closed.
    if (confirmed.length !== 1) return {
      result: "UNKNOWN",
      reason: confirmed.length > 1 ? "Duplicate authorization evidence." :
        "No confirmed authorization found within bounded scan; manual review required.",
    };
    return { result: "MATCHED", transactionHash: confirmed[0] };
  } catch {
    return { result: "UNKNOWN", reason: "Base RPC authorization search could not be completed." };
  }
}
