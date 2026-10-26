import { prisma } from "@/lib/prisma";
import { CommerceError } from "@/lib/agent-commerce";
import { ownedPaymentProvider, PaymentRoutingError } from "@/lib/payment-provider-routing";
import { x402CheckoutState } from "@/lib/x402-only-routing";
import { readX402Config } from "@/lib/x402-config";
import { inspectX402MainnetReadiness } from "@/lib/x402-mainnet-readiness";
import { appUrl } from "@/lib/env";

/** Only return an x402 wallet review link; never open a legacy payment. */
export async function whatsappPaymentLink(userId: string, bookingId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { vendor: true, paystackAttempt: { select: { id: true } } } });
  if (!booking || booking.userId !== userId) throw new CommerceError("Order unavailable.");
  if (booking.paymentStatus === "REFUNDED" || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new CommerceError("This order is closed. Check Orders before paying.");
  if (booking.paymentStatus === "PAID") return { paid: true as const };
  if (booking.vendor && (booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED")) throw new CommerceError("This merchant cannot accept payments yet.");
  let owner;
  try { owner = ownedPaymentProvider(booking); }
  catch (error) { if (error instanceof PaymentRoutingError) throw new CommerceError(error.message); throw error; }
  if (owner && owner !== "x402" && owner !== "x402-mainnet")
    throw new CommerceError("This order has a historical payment attempt. Do not pay again using x402. Check Orders or contact support for reconciliation.");
  const state = x402CheckoutState(booking, { testnet: readX402Config().available, mainnet: inspectX402MainnetReadiness().ready });
  const choice = state.available[0];
  if (!choice) throw new CommerceError("x402 wallet payments are not ready. The order has not been charged. Check Orders before retrying.");
  return { paid: false as const,
    url: appUrl() + "/checkout/x402" + (choice === "x402-mainnet" ? "/mainnet" : "") + "?bookingId=" + encodeURIComponent(bookingId),
    testMode: choice === "x402" };
}
