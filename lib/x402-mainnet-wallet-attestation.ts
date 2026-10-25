import { recoverMessageAddress } from "viem";

/**
 * Verify EOA control of NOWWW's receiving wallet without ever requiring a
 * private key or executing a transfer. This is NOT proof of legal entity
 * authority, compliance approval or the customer's payment authorization.
 */
export type WalletOwnershipChallenge = Readonly<{
  wallet: string;
  nonce: string;
  appOrigin: string;
  issuedAt: string;
  expiresAt: string;
}>;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^0x[0-9a-fA-F]{64}$/;
const SIGNATURE = /^0x[0-9a-fA-F]{130}$/;
export function ownershipChallengeMessage(challenge: WalletOwnershipChallenge): string {
  return [
    "NOWWW BUSINESS TREASURY WALLET CONTROL",
    "This message does not transfer or authorise any funds.",
    "Network: Base Mainnet (eip155:8453)",
    "Wallet: " + challenge.wallet.toLowerCase(),
    "NOWWW origin: " + challenge.appOrigin,
    "Nonce: " + challenge.nonce,
    "Issued: " + challenge.issuedAt,
    "Expires: " + challenge.expiresAt,
  ].join("\n");
}
export async function verifyTreasuryWalletControl(
  challenge: WalletOwnershipChallenge,
  signature: string,
  expectedReceiver: string,
  expectedOrigin: string,
  now = new Date(),
): Promise<boolean> {
  if (!ADDRESS.test(challenge.wallet) || /^0x0{40}$/i.test(challenge.wallet) ||
      !ADDRESS.test(expectedReceiver) || challenge.wallet.toLowerCase() !== expectedReceiver.toLowerCase() ||
      !NONCE.test(challenge.nonce) || !SIGNATURE.test(signature) ||
      challenge.appOrigin !== expectedOrigin || !expectedOrigin.startsWith("https://"))
    return false;
  const issued = Date.parse(challenge.issuedAt), expires = Date.parse(challenge.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) ||
      issued > now.getTime() || expires <= now.getTime() ||
      expires - issued > 24 * 60 * 60 * 1000) return false;
  try {
    const signer = await recoverMessageAddress({
      message: ownershipChallengeMessage(challenge),
      signature: signature as `0x${string}`,
    });
    return signer.toLowerCase() === expectedReceiver.toLowerCase();
  } catch { return false; }
}

/**
 * A signed wallet message provided by the business and separately reviewed
 * may be stored as a bounded public attestation in preview/server env. Never
 * turn an attestation into authority to make payouts.
 */
export async function assertTreasuryWalletAttestation(env: Readonly<Record<string, string | undefined>> = process.env) {
  let challenge: WalletOwnershipChallenge;
  try { challenge = JSON.parse(env.NOWWW_X402_MAINNET_WALLET_CHALLENGE || "") as WalletOwnershipChallenge; }
  catch { throw new Error("NOWWW receiving-wallet ownership challenge is missing."); }
  const signature = env.NOWWW_X402_MAINNET_WALLET_SIGNATURE ?? "";
  const expectedReceiver = env.NOWWW_X402_MAINNET_PAY_TO ?? "";
  const expectedOrigin = env.NEXT_PUBLIC_APP_URL || env.APP_URL || "";
  if (!await verifyTreasuryWalletControl(challenge, signature, expectedReceiver, expectedOrigin))
    throw new Error("Business treasury wallet control has not been cryptographically verified.");
}
