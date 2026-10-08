import { after } from "next/server";

/** A verified provider callback may wake the durable outbox. Cron is the fallback. */
export function scheduleWhatsAppPaymentDelivery() {
  try {
    after(async () => {
      try {
        const { recoverWhatsAppReceipts } = await import("@/lib/messaging/whatsapp-receipts");
        const { flushWhatsAppInbox } = await import("@/lib/messaging/whatsapp-queue");
        if (await recoverWhatsAppReceipts()) await flushWhatsAppInbox();
      } catch { /* The five-minute recovery worker owns retries; never undo verified payment. */ }
    });
  } catch { /* Outside a request lifecycle, the recovery worker still owns delivery. */ }
}
