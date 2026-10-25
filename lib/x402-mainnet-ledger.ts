import type { Booking, Prisma } from "@prisma/client";
import { X402_MAINNET_NETWORK, X402_MAINNET_USDC } from "@/lib/x402-mainnet-readiness";
import { x402Digest } from "@/lib/x402-protocol";

/** Called ONLY inside markBookingPaid's locked booking transaction. */
export async function assertMainnetSettlementForLedger(
  tx: Prisma.TransactionClient,
  booking: Booking,
  evidence: { intentId: string; transaction: string } | undefined,
  chargedCents: number | undefined,
) {
  if (!evidence || !/^0x[0-9a-f]{64}$/.test(evidence.transaction) ||
      booking.paymentProvider !== "x402-mainnet" || booking.stripeSessionId || booking.stripePaymentIntentId)
    throw new Error("An original mainnet settlement with exclusive provider ownership is required.");
  const intent = await tx.x402MainnetIntent.findUnique({ where: { id: evidence.intentId } });
  const other = await tx.paystackAttempt.findUnique({ where: { bookingId: booking.id }, select: { id: true } });
  if (!intent || other || intent.bookingId !== booking.id || intent.userId !== booking.userId ||
      intent.network !== X402_MAINNET_NETWORK || intent.asset.toLowerCase() !== X402_MAINNET_USDC.toLowerCase() ||
      intent.currency !== "ZAR" || intent.amountCents !== chargedCents ||
      intent.status !== "SETTLED" && intent.status !== "PAID" ||
      intent.transaction !== evidence.transaction || !intent.proofDigest || !intent.payer ||
      !intent.settlementReceipt || /^0x0{40}$/i.test(intent.receiver))
    throw new Error("Mainnet settlement ownership or proof is incomplete.");
  const terms = intent.terms as { network?: string; asset?: string; payTo?: string; amount?: string; nonce?: string; amountCents?: number } | null;
  if (!terms || x402Digest(terms) !== intent.termsDigest ||
      terms.network !== X402_MAINNET_NETWORK || terms.asset?.toLowerCase() !== intent.asset.toLowerCase() ||
      terms.payTo?.toLowerCase() !== intent.receiver.toLowerCase() ||
      terms.nonce !== intent.nonce || terms.amount !== intent.amountAtomic ||
      terms.amountCents !== intent.amountCents) throw new Error("Frozen mainnet payment terms changed.");
  const receipt = intent.settlementReceipt as { transaction?: unknown; network?: unknown; payer?: unknown; amount?: unknown; independentlyVerified?: unknown; blockNumber?: unknown };
  if (receipt.transaction !== evidence.transaction || receipt.network !== X402_MAINNET_NETWORK ||
      typeof receipt.payer !== "string" || receipt.payer.toLowerCase() !== intent.payer.toLowerCase() ||
      receipt.amount !== intent.amountAtomic || receipt.independentlyVerified !== true ||
      typeof receipt.blockNumber !== "string" || !/^[1-9][0-9]*$/.test(receipt.blockNumber))
    throw new Error("Independently confirmed chain settlement is required.");
  const total = booking.totalCents ?? Math.round(booking.total * 100);
  if (booking.status !== "CANCELLED" &&
      (total !== intent.totalCents || booking.creditAppliedCents !== intent.creditCents ||
       total - booking.creditAppliedCents !== intent.amountCents || booking.currency.toUpperCase() !== "ZAR"))
    throw new Error("Order value drift: manual reconciliation required.");
  const already = await tx.paymentEvent.findUnique({ where: { providerEventId: `x402-mainnet:settled:${evidence.transaction}` } });
  if (already && (already.bookingId !== booking.id || already.amountCents !== chargedCents))
    throw new Error("Settlement transaction has already been claimed by a different order.");
  await tx.x402MainnetIntent.update({ where: { id: intent.id }, data: { status: "PAID" } });
  await tx.paymentEvent.upsert({
    where: { providerEventId: `x402-mainnet:settled:${evidence.transaction}` },
    create: {
      provider: "x402-mainnet", providerEventId: `x402-mainnet:settled:${evidence.transaction}`,
      bookingId: booking.id, amountCents: intent.amountCents, currency: "zar",
      type: "charge.success", status: "PROCESSED", processedAt: new Date(),
      paymentIntentId: evidence.transaction,
    },
    update: { status: "PROCESSED", processedAt: new Date() },
  });
  const priorEvent = await tx.x402MainnetEvent.findUnique({ where: { eventKey: `mainnet:accounting:${intent.id}` } });
  if (!priorEvent) await tx.x402MainnetEvent.create({
    data: {
      intentId: intent.id, eventKey: `mainnet:accounting:${intent.id}`,
      fromState: "SETTLED", toState: "PAID", actor: "SYSTEM",
      evidence: { transaction: evidence.transaction },
    },
  });
}
