import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/admin";
import { enforceShared } from "@/lib/rate-limit-store";
import { prisma } from "@/lib/prisma";
import { inspectX402MainnetReadiness } from "@/lib/x402-mainnet-readiness";
import { assertTreasuryWalletAttestation } from "@/lib/x402-mainnet-wallet-attestation";
import { facilitatorSettings, assertSupportedProductionRail } from "@/lib/x402-mainnet-facilitator";
import { fetchApprovedTreasuryQuote } from "@/lib/x402-mainnet-fx-reference";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});
/**
 * ADMIN-ONLY diagnostic. Never submits signatures or initiates payments.
 * All returned facts are booleans and static release reasons, never secrets,
 * quotes, wallet addresses, provider tokens or underlying database errors.
 */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const limited = await enforceShared(req, "checkout", "mainnet-admin-readiness", "Too many readiness checks.");
  if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
  const preflight = inspectX402MainnetReadiness();
  const checks = await Promise.allSettled([
    assertTreasuryWalletAttestation(),
    (async () => { await assertSupportedProductionRail(facilitatorSettings()); })(),
    (async () => { await fetchApprovedTreasuryQuote(); })(),
    (async () => {
      // This requires deployed X402 migrations, not merely a working driver.
      await prisma.x402MainnetIntent.count({ take: 1 });
    })(),
  ]);
  return json({
    network: preflight.network,
    asset: preflight.asset,
    // Never permit a human to mistake this read-only screen for a go-live switch.
    liveCheckoutAllowed: false,
    releaseReady: preflight.ready,
    releaseBlockers: preflight.blockers,
    checks: {
      businessWalletSignatureVerified: checks[0].status === "fulfilled",
      facilitatorMainnetV2Supported: checks[1].status === "fulfilled",
      approvedCurrentQuoteAvailable: checks[2].status === "fulfilled",
      paymentDatabaseAndMigrationsReadable: checks[3].status === "fulfilled",
    },
    instructions: "Correct missing evidence and rerun all release acceptance tests before authorizing the first mainnet canary. Do not request a customer's wallet signature while releaseReady is false.",
  });
}
