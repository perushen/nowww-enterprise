import { NextResponse } from "next/server";
import { resolveIdentity } from "@/lib/auth/identity";
import { prisma } from "@/lib/prisma";
import { enforceShared } from "@/lib/rate-limit-store";
import { inspectX402MainnetReadiness } from "@/lib/x402-mainnet-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const ID = /^[a-zA-Z0-9_-]{1,100}$/;

/**
 * Read-only owner-scoped mainnet payment status. This endpoint cannot prepare
 * an intent, ask a wallet to sign, charge, post funds or trigger settlement.
 * Do not expose nonce, signature, raw terms or PII in its response.
 */
export async function GET(request: Request) {
  const identity = await resolveIdentity(request);
  if (!identity) return reply({ error: "Unauthorized" }, 401);
  const limited = await enforceShared(request, "checkout", identity.userId, "Too many payment status requests; check the original order shortly.");
  if (limited) { limited.headers.set("Cache-Control", "private, no-store"); return limited; }
  const bookingId = new URL(request.url).searchParams.get("bookingId") ?? "";
  if (!ID.test(bookingId)) return reply({ error: "A valid order reference is required." }, 400);
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { userId: true, paymentStatus: true, paymentProvider: true },
    });
    if (!booking || booking.userId !== identity.userId) return reply({ error: "Order unavailable." }, 404);
    const intent = await prisma.x402MainnetIntent.findUnique({
      where: { bookingId },
      select: { id: true, status: true, network: true, asset: true, amountCents: true, currency: true, expiresAt: true, transaction: true, updatedAt: true },
    });
    const readiness = inspectX402MainnetReadiness();
    return reply({
      bookingId,
      available: false,
      reason: "Mainnet checkout and settlement are not yet released.",
      bookingPaymentStatus: booking.paymentStatus,
      bookingProvider: booking.paymentProvider,
      intent: intent ? {
        reference: intent.id,
        state: intent.status,
        network: intent.network,
        asset: intent.asset,
        amountCents: intent.amountCents,
        currency: intent.currency,
        expiresAt: intent.expiresAt,
        transaction: intent.transaction,
        updatedAt: intent.updatedAt,
      } : null,
      deploymentReady: readiness.ready,
    });
  } catch {
    return reply({ error: "Payment status is temporarily unavailable. Do not start a new payment; check the original order." }, 503);
  }
}
