import { recoverTypedDataAddress, type Hex } from "viem";
import { X402_MAINNET_USDC } from "./x402-mainnet-readiness";
import type { MainnetPaymentIntent } from "./x402-mainnet-reconciliation";

/**
 * Validate an EIP-3009 USDC authorization before a facilitator may receive it.
 * The saved intent must be read from private server storage. This function
 * cannot sign, broadcast, settle, or mark a booking paid.
 */
export type MainnetAuthorization = Readonly<{
  from: string;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: string;
}>;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^0x[0-9a-fA-F]{64}$/;
const SIG = /^0x[0-9a-fA-F]{130}$/;
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" },
    { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
} as const;

export async function validateMainnetAuthorization(
  intent: MainnetPaymentIntent,
  authorization: MainnetAuthorization,
  signature: string,
  expiresAtSeconds: bigint,
  nowSeconds = BigInt(Math.floor(Date.now() / 1000)),
): Promise<{ payer: string; nonce: string; signature: Hex }> {
  if (intent.chainId !== 8453 || intent.token !== X402_MAINNET_USDC ||
      !ADDRESS.test(intent.payer) || !ADDRESS.test(intent.recipient) ||
      !NONCE.test(intent.authorizationNonce) || intent.amountAtomic <= 0n ||
      !ADDRESS.test(authorization.from) || !ADDRESS.test(authorization.to) ||
      !SIG.test(signature) ||
      !eq(authorization.from, intent.payer) || !eq(authorization.to, intent.recipient) ||
      !eq(authorization.nonce, intent.authorizationNonce) ||
      authorization.value !== intent.amountAtomic.toString() ||
      authorization.validAfter !== "0" ||
      authorization.validBefore !== expiresAtSeconds.toString() ||
      expiresAtSeconds <= nowSeconds) throw new Error("Mainnet wallet authorization does not match the original saved payment.");
  let signer: string;
  try {
    signer = await recoverTypedDataAddress({
      domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: X402_MAINNET_USDC },
      types: TYPES, primaryType: "TransferWithAuthorization",
      message: {
        from: authorization.from as Hex, to: authorization.to as Hex,
        value: intent.amountAtomic, validAfter: 0n,
        validBefore: expiresAtSeconds, nonce: intent.authorizationNonce as Hex,
      },
      signature: signature as Hex,
    });
  } catch { throw new Error("Mainnet wallet signature verification failed."); }
  if (!eq(signer, intent.payer)) throw new Error("Wallet signature does not belong to the original payer.");
  return { payer: signer.toLowerCase(), nonce: intent.authorizationNonce, signature: signature as Hex };
}
