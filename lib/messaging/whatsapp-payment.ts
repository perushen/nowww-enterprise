import { isTestPaymentStatus, TEST_PAYMENT_MESSAGE } from "@/lib/test-payment";
import { prisma } from "@/lib/prisma";
import { createStripeCheckout, resolveProvider } from "@/lib/payments";
import { createPaystackCheckout } from "@/lib/paystack-payments";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { CommerceError } from "@/lib/agent-commerce";

/** Called only for a linked account and its explicitly confirmed order. */
export async function whatsappPaymentLink(userId: string, bookingId: string) {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: { vendor: true } });
  if (!booking || booking.userId !== userId) throw new CommerceError("Order unavailable.");
  if(isTestPaymentStatus(booking.paymentStatus))throw new CommerceError(TEST_PAYMENT_MESSAGE);
  if (booking.paymentStatus === "REFUNDED" || ["CANCELLED", "COMPLETED"].includes(booking.status)) throw new CommerceError("This order is closed. Check Orders before paying.");
  if (booking.paymentStatus === "PAID") return { paid: true as const };
  if (booking.vendor && (booking.vendor.proposalOnly || booking.vendor.approvalStatus !== "APPROVED")) throw new CommerceError("This merchant cannot accept payments yet.");
  const provider = booking.paymentProvider === "paystack" ? "paystack" : booking.stripeSessionId ? "stripe" : resolveProvider("auto");
  if (provider === "demo") throw new CommerceError("WhatsApp checkout requires a configured payment provider.");
  if (provider === "paystack") {
    const result = await createPaystackCheckout(bookingId);
    return { paid: false as const, url: safeCheckoutUrl(result.url, provider), testMode: result.testMode };
  }
  const { session } = await createStripeCheckout(bookingId);
  return { paid: false as const, url: safeCheckoutUrl(session.url, provider), testMode: !session.livemode };
}
