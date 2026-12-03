import { prisma } from "@/lib/prisma";
import { deliveryHealth } from "@/lib/push/queue";
import { paymentProvider } from "@/lib/env";

/**
 * Read-only operational facts: separate nonfinancial and full-recovery workers,
 * push scheduler execution, the queue and the latest provider webhook receipt.
 * A worker receipt or empty queue does not prove a provider/device received push.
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
export const SCHEDULER_STALE_MINUTES = 15;

export type WorkerReceipt = {
  lastRanAt: string | null;
  minutesAgo: number | null;
  stalled: boolean;
  unreadable: boolean;
  invalidTimestamp: boolean;
  /** Counts only; raw worker errors and payloads never leave this helper. */
  errorCount: number | null;
};

export type SystemHealth = {
  /** Optional so older cached reports remain explicitly unknown in the UI. */
  operations?: WorkerReceipt & { paymentRecoveryDeferred: number | null };
  pushScheduler?: WorkerReceipt;
  sweep: {
    configured: boolean;
    lastRanAt: string | null;
    minutesAgo: number | null;
    stalled: boolean;
    unreadable: boolean;
    invalidTimestamp?: boolean;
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

type Heartbeat = { name: string; ranAt: Date; detail?: unknown };
const count = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
function receipt(beat: Heartbeat | null, readable: boolean, now: number, push = false): WorkerReceipt {
  const timestamp = beat?.ranAt?.getTime();
  const valid = timestamp !== undefined && Number.isFinite(timestamp) && timestamp <= now;
  const detail = beat?.detail && typeof beat.detail === "object" && !Array.isArray(beat.detail) ? beat.detail as Record<string, unknown> : null;
  return {
    lastRanAt: valid ? beat!.ranAt.toISOString() : null,
    minutesAgo: valid ? Math.floor((now - timestamp) / 60_000) : null,
    stalled: readable && (!valid || now - timestamp > SCHEDULER_STALE_MINUTES * 60_000),
    unreadable: !readable,
    invalidTimestamp: !!beat && !valid,
    errorCount: push ? count(detail?.failed) : Array.isArray(detail?.errors) ? detail.errors.length : null,
  };
}

export async function systemHealth(now = Date.now()): Promise<SystemHealth> {
  const configured = Boolean(process.env.CRON_SECRET?.trim());
  const provider = paymentProvider();

  let beats: Heartbeat[] | null = null;
  try {
    beats = await prisma.opsHeartbeat.findMany({
      where: { name: { in: ["recovery", "operations", "push-recovery", `webhook:${provider}`] } },
      select: { name: true, ranAt: true, detail: true },
    });
  } catch {
    beats = null;
  }

  const recovery = beats?.find((b) => b.name === "recovery") ?? null;
  const webhook = beats?.find((b) => b.name === `webhook:${provider}`) ?? null;
  const recoveryTime = recovery?.ranAt?.getTime();
  const recoveryValid = recoveryTime !== undefined && Number.isFinite(recoveryTime) && recoveryTime <= now;
  const minutesAgo = recoveryValid ? Math.floor((now - recoveryTime) / 60_000) : null;
  const operations = beats?.find(b => b.name === "operations") ?? null;
  const operationsDetail = operations?.detail && typeof operations.detail === "object" && !Array.isArray(operations.detail) ? operations.detail as Record<string, unknown> : null;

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
    operations: { ...receipt(operations, beats !== null, now), paymentRecoveryDeferred: count(operationsDetail?.paymentRecoveryDeferred) },
    pushScheduler: receipt(beats?.find(b => b.name === "push-recovery") ?? null, beats !== null, now, true),
    sweep: {
      configured,
      lastRanAt: recoveryValid ? recovery!.ranAt.toISOString() : null,
      minutesAgo,
      // Never having run is stalled, exactly as /api/health says.
      stalled: beats !== null && (!recoveryValid || now - recoveryTime > SWEEP_STALE_MINUTES * 60_000),
      unreadable: beats === null,
      invalidTimestamp: !!recovery && !recoveryValid,
    },
    push,
    webhook: {
      provider,
      lastAt: webhookAt ? webhookAt.toISOString() : null,
      measured: webhookMeasured,
    },
  };
}
