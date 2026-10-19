import { prisma } from "@/lib/prisma";
import { expireLapsedOffers, openWave } from "@/lib/dispatch-offers";
import { dispatchExhausted, pilotConfig } from "@/lib/pilot-config";
import { expireInventoryReservations } from "@/lib/inventory";
import { queueDriverDocumentExpiryAlerts } from "@/lib/driver-document-expiry-alerts";

type OperationsResult = {
  offersExpired: number;
  wavesOpened: number;
  paymentRecoveryDeferred: number;
  documentExpiry: Awaited<ReturnType<typeof queueDriverDocumentExpiryAlerts>> | null;
  errors: Array<"document_expiry" | "expire_offers" | "inventory_expiry" | "dispatch_deferred" | "dispatch_read" | "dispatch_wave" | "heartbeat">;
};

/** Offer maintenance only. Financial recovery retains its separate worker. */
export async function runOperationsRecovery(): Promise<OperationsResult> {
  const config = pilotConfig();
  const result: OperationsResult = { offersExpired: 0, wavesOpened: 0, paymentRecoveryDeferred: 0, documentExpiry: null, errors: [] };
  const failed = (step: OperationsResult["errors"][number]) => {
    if (!result.errors.includes(step)) result.errors.push(step);
  };
  try {
    result.offersExpired = await expireLapsedOffers();
  } catch { failed("expire_offers"); }
  try { await expireInventoryReservations(); } catch { failed("inventory_expiry"); }

  const queue = { status: "PENDING" as const, paymentStatus: "PAID" as const,
    dispatchReady: true, driverId: null, fulfillment: "delivery" };
  const cutoff = new Date(Date.now() - config.dispatchMaxSeconds * 1000);
  try {
    result.paymentRecoveryDeferred = await prisma.booking.count({
      where: { ...queue, dispatchOpenedAt: { lt: cutoff } },
    });
  } catch { failed("dispatch_deferred"); }

  try {
    // Exhausted jobs remain with payment recovery, but must not consume the
    // entire bounded batch and starve still-eligible jobs indefinitely.
    // openWave retains its driver selection, eligibility and atomic wave CAS.
    const bookings = await prisma.booking.findMany({
      where: { ...queue, OR: [{ dispatchOpenedAt: null }, { dispatchOpenedAt: { gte: cutoff } }] },
      orderBy: { createdAt: "asc" }, take: 50,
      select: { id: true, dispatchOpenedAt: true },
    });
    for (const booking of bookings) {
      // Expired dispatch may require cancellation/refund judgement. This
      // worker records the deferral without changing that booking or money.
      if (dispatchExhausted(booking.dispatchOpenedAt, Date.now(), config)) {
        result.paymentRecoveryDeferred++;
        continue;
      }
      try {
        const wave = await openWave(booking.id, config);
        if (wave.offered > 0) result.wavesOpened++;
      } catch { failed("dispatch_wave"); }
    }
  } catch { failed("dispatch_read"); }

  try { result.documentExpiry = await queueDriverDocumentExpiryAlerts(); } catch { failed("document_expiry"); }

  try {
    const ranAt = new Date();
    await prisma.opsHeartbeat.upsert({
      where: { name: "operations" },
      create: { name: "operations", ranAt, detail: result },
      update: { ranAt, detail: result },
    });
  } catch { failed("heartbeat"); }
  return result;
}
