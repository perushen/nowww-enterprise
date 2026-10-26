import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import {
  ownershipChallengeMessage,
  verifyTreasuryWalletControl,
  type WalletOwnershipChallenge,
} from "@/lib/x402-mainnet-wallet-attestation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const respond = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^0x[0-9a-fA-F]{64}$/;
const SIGNATURE = /^0x[0-9a-fA-F]{130}$/;
const appOrigin = () => process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://nowww.co.za";

/**
 * Single, explicitly provisioned, time-bound preview/business challenge.
 * Any change to receiver/nonce, or expiry, invalidates the signature.
 * A successful signature is proof of key control, NOT custody/funds-flow approval.
 */
function challengeFromConfig(now = Date.now()): WalletOwnershipChallenge | null {
  let parsed: unknown;
  try { parsed = JSON.parse(process.env.NOWWW_X402_MAINNET_WALLET_CHALLENGE || "null"); }
  catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const c = parsed as Partial<WalletOwnershipChallenge>;
  const receiver = process.env.NOWWW_X402_MAINNET_PAY_TO || "";
  if (typeof c.wallet !== "string" || !ADDRESS.test(c.wallet) ||
      !ADDRESS.test(receiver) || c.wallet.toLowerCase() !== receiver.toLowerCase() ||
      !c.nonce || !NONCE.test(c.nonce) ||
      typeof c.appOrigin !== "string" || c.appOrigin !== appOrigin() ||
      !c.appOrigin.startsWith("https://") ||
      typeof c.issuedAt !== "string" || typeof c.expiresAt !== "string")
    return null;
  const issued = Date.parse(c.issuedAt), expires = Date.parse(c.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) ||
      issued > now || expires <= now || expires - issued > 86_400_000) return null;
  return c as WalletOwnershipChallenge;
}
async function protectedRequest(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const limited = await enforceShared(req, "checkout", "admin-x402-wallet-control", "Too many wallet checks.");
  if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
  return null;
}
/** Only an authenticated operator can read this signed-message challenge. */
export async function GET(req: Request) {
  const denied = await protectedRequest(req);
  if (denied) return denied;
  const challenge = challengeFromConfig();
  if (!challenge) return respond({ error: "A valid business wallet challenge has not been provisioned or has expired." }, 503);
  return respond({
    wallet: challenge.wallet, network: "eip155:8453",
    message: ownershipChallengeMessage(challenge),
    issuedAt: challenge.issuedAt, expiresAt: challenge.expiresAt,
    status: "AWAITING_WALLET_SIGNATURE",
    notice: "This is a no-transfer ownership message, not authorization to charge customers, approve payouts or enable mainnet.",
  });
}
/** Verify EIP-191 personal_sign; never store a raw signature or mark a release approved. */
export async function POST(req: Request) {
  const denied = await protectedRequest(req);
  if (denied) return denied;
  const challenge = challengeFromConfig();
  if (!challenge) return respond({ error: "Wallet challenge has expired. Generate a new challenge." }, 503);
  let body: unknown;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > 550) return respond({ error: "Request too large." }, 413);
    body = JSON.parse(raw);
  } catch { return respond({ error: "Invalid signed-message request." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !("signature" in body) ||
      typeof body.signature !== "string" || !SIGNATURE.test(body.signature))
    return respond({ error: "An EIP-191 message signature is required." }, 400);
  const signature = body.signature;
  const verified = await verifyTreasuryWalletControl(
    challenge, signature, process.env.NOWWW_X402_MAINNET_PAY_TO || "", appOrigin(),
  );
  if (!verified) return respond({ verified: false, error: "Signer does not control the configured NOWWW receiver, or the challenge is invalid." }, 422);
  return respond({
    verified: true,
    wallet: challenge.wallet,
    expiresAt: challenge.expiresAt,
    signature,
    releaseApproved: false,
    notice: "Wallet key control confirmed. Independent business mandate, treasury policy and payment acceptance remain required.",
  });
}
