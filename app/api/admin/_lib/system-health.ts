import { prisma } from "@/lib/prisma";
import { deliveryHealth } from "@/lib/push/queue";
import { paymentProvider } from "@/lib/env";

/**
 * The three background facts an operator cannot see from an order: whether the
 * recovery sweep is running, whether push is being delivered, and whether the
 * payment provider can reach us.
 *
 * Read from the same receipts /api/health reads (the OpsHeartbeat rows and the
 * push queue), so the strip and the health endpoint cannot disagree. Read-only.
 * Unlike /api/health, the webhook time is reported even when the
 * PAYSTACK_WEBHOOK_CONFIGURED override is set, because an operator wants to
 * know when one last arrived, not whether someone promised it would. Paystack
 * leaves an OpsHeartbeat receipt; Stripe does not, but every signed Stripe
 * delivery is stored as a PaymentEvent whose id is the provider's `evt_` id
 * (client confirmations use `session_confirm:` and are not counted).
 */

/** Matches SWEEP_STALE_MINUTES in /api/health. */
export const SWEEP_STALE_MINUTES = 120;

export type SystemHealth = {
  sweep: {
    configured: boolean;
    lastRanAt: string | null;
    minutesAgo: number | null;
    stalled: boolean;
    unreadable: boolean;
  };
  push: {
    pending: number;
    failed: number;
    abandoned: number;
    oldestDueAgeSeconds: number | null;
    workerStalled: boolean;
    webPushConfigured: boolean;
    activeDevices: number;
  } | null;
  webhook: {
    provider: string;
    lastAt: string | null;
    /** False when the arrival could not be read, so "never" is not claimed. */
    measured: boolean;
  };
};

export async function systemHealth(now = Date.now()): Promise<SystemHealth> {
  const configured = Boolean(process.env.CRON_SECRET?.trim());
  const provider = paymentProvider();

  let beats: Array<{ name: string; ranAt: Date }> | null = null;
  try {
    beats = await prisma.opsHeartbeat.findMany({
      where: { name: { in: ["recovery", `webhook:${provider}`] } },
      select: { name: true, ranAt: true },
    });
  } catch {
    beats = null;
  }

  const recovery = beats?.find((b) => b.name === "recovery") ?? null;
  const webhook = beats?.find((b) => b.name === `webhook:${provider}`) ?? null;
  const minutesAgo = recovery ? Math.floor((now - recovery.ranAt.getTime()) / 60_000) : null;

  let webhookAt: Date | null = webhook?.ranAt ?? null;
  let webhookMeasured = beats !== null;
  if (provider === "stripe") {
    try {
      const last = await prisma.paymentEvent.findFirst({
        where: { provider: "stripe", providerEventId: { startsWith: "evt_" } },
        orderBy: { receivedAt: "desc" },
        select: { receivedAt: true },
      });
      webhookAt = last?.receivedAt ?? null;
      webhookMeasured = true;
    } catch {
      webhookMeasured = false;
    }
  }

  let push: SystemHealth["push"] = null;
  try {
    const h = await deliveryHealth(new Date(now));
    push = {
      pending: h.pending,
      failed: h.failed,
      abandoned: h.abandoned,
      oldestDueAgeSeconds: h.oldestDueAgeSeconds,
      workerStalled: h.workerStalled,
      webPushConfigured: h.webPushConfigured,
      activeDevices: h.activeDevices,
    };
  } catch {
    push = null;
  }

  return {
    sweep: {
      configured,
      lastRanAt: recovery ? recovery.ranAt.toISOString() : null,
      minutesAgo,
      // Never having run is stalled, exactly as /api/health says.
      stalled: beats !== null && (minutesAgo === null || minutesAgo > SWEEP_STALE_MINUTES),
      unreadable: beats === null,
    },
    push,
    webhook: {
      provider,
      lastAt: webhookAt ? webhookAt.toISOString() : null,
      measured: webhookMeasured,
    },
  };
}
