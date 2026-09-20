import { prisma } from "@/lib/prisma";
import { sendExpoPush, sendWebPush, isExpoToken, webPushConfigured } from "@/lib/push/transports";

/**
 * Durable push delivery.
 *
 * A notification row is not evidence that anyone was told. Every device that
 * should hear about a notification gets its own delivery row, which is retried
 * on a backoff and eventually abandoned so a dead device cannot be retried
 * forever.
 */

/** Attempts before a delivery is handed to a person instead. */
const MAX_ATTEMPTS = 5;
/** A device that fails this many times in a row is retired. */
const MAX_DEVICE_FAILURES = 10;

/** Exponential backoff, capped. Attempt 1 waits a minute, attempt 5 waits ~16. */
export function backoffMs(attempts: number) {
  return Math.min(2 ** Math.max(0, attempts - 1), 16) * 60_000;
}

/**
 * Queue a notification for every live device the recipient has.
 *
 * Queuing only writes rows: nothing is sent here, so a slow or unreachable push
 * service can never delay the request that created the notification.
 */
export async function queueNotificationDelivery(notificationId: string, userId: string) {
  const devices = await prisma.pushDevice.findMany({
    where: { userId, enabled: true, revokedAt: null },
    select: { id: true, platform: true, token: true },
  });
  if (!devices.length) return 0;

  const result = await prisma.notificationDelivery.createMany({
    data: devices.map((device) => ({
      notificationId,
      deviceId: device.id,
      channel: device.platform === "WEB" ? ("WEB_PUSH" as const) : ("EXPO_PUSH" as const),
      status: "PENDING" as const,
      nextAttemptAt: new Date(),
    })),
    skipDuplicates: true,
  });
  return result.count;
}

type DueDelivery = {
  id: string;
  attempts: number;
  channel: "WEB_PUSH" | "EXPO_PUSH";
  notification: { title: string; body: string; type: string; data: unknown };
  device: { id: string; token: string; failureCount: number } | null;
};

/** Record the outcome of one attempt, including retiring a dead device. */
async function settle(delivery: DueDelivery, verdict: {
  ok: boolean; deviceGone: boolean; retryable: boolean; detail?: string;
}) {
  const attempts = delivery.attempts + 1;

  if (verdict.ok) {
    await prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: { status: "SENT", attempts, deliveredAt: new Date(), nextAttemptAt: null, lastError: null },
    });
    if (delivery.device?.failureCount) {
      // A success clears the run of failures, so an intermittent device is not
      // retired for problems it has recovered from.
      await prisma.pushDevice.update({
        where: { id: delivery.device.id },
        data: { failureCount: 0, lastSeenAt: new Date() },
      });
    }
    return "sent" as const;
  }

  if (verdict.deviceGone && delivery.device) {
    await prisma.pushDevice.update({
      where: { id: delivery.device.id },
      data: { enabled: false, revokedAt: new Date() },
    });
    await prisma.notificationDelivery.update({
      where: { id: delivery.id },
      data: { status: "ABANDONED", attempts, nextAttemptAt: null, lastError: verdict.detail ?? "Device is gone" },
    });
    return "device_gone" as const;
  }

  const exhausted = !verdict.retryable || attempts >= MAX_ATTEMPTS;
  await prisma.notificationDelivery.update({
    where: { id: delivery.id },
    data: {
      status: exhausted ? "ABANDONED" : "FAILED",
      attempts,
      lastError: verdict.detail ?? "Delivery failed",
      nextAttemptAt: exhausted ? null : new Date(Date.now() + backoffMs(attempts)),
    },
  });

  if (delivery.device) {
    const failureCount = delivery.device.failureCount + 1;
    await prisma.pushDevice.update({
      where: { id: delivery.device.id },
      data: {
        failureCount,
        // Retire a device that has failed persistently, rather than carrying it
        // forever and paying for the attempts.
        ...(failureCount >= MAX_DEVICE_FAILURES ? { enabled: false, revokedAt: new Date() } : {}),
      },
    });
  }
  return exhausted ? ("abandoned" as const) : ("failed" as const);
}

/**
 * Send everything that is due.
 *
 * Called by the recovery sweep, so a delivery that failed while the request
 * that created it was long finished still gets another chance.
 */
export async function flushDeliveries(take = 50) {
  const due = (await prisma.notificationDelivery.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
    },
    orderBy: { createdAt: "asc" },
    take,
    select: {
      id: true, attempts: true, channel: true,
      notification: { select: { title: true, body: true, type: true, data: true } },
      device: { select: { id: true, token: true, failureCount: true } },
    },
  })) as DueDelivery[];

  const summary = { sent: 0, failed: 0, abandoned: 0, deviceGone: 0 };

  for (const delivery of due) {
    if (!delivery.device) {
      // The device was deleted out from under the delivery.
      await prisma.notificationDelivery.update({
        where: { id: delivery.id },
        data: { status: "ABANDONED", lastError: "Device no longer exists", nextAttemptAt: null },
      });
      summary.abandoned++;
      continue;
    }

    const verdict = delivery.channel === "WEB_PUSH"
      ? await sendWebPush(delivery.device.token)
      // A web endpoint queued as Expo, or the reverse, is a data fault rather
      // than a transport failure; the transport reports it as permanent.
      : await sendExpoPush(delivery.device.token, {
          title: delivery.notification.title,
          body: delivery.notification.body,
          // Decides the expiry and the Android channel: a message and a job offer
          // are not equally urgent and must not expire alike.
          type: delivery.notification.type,
          data: {
            type: delivery.notification.type,
            ...(delivery.notification.data && typeof delivery.notification.data === "object"
              ? (delivery.notification.data as Record<string, unknown>)
              : {}),
          },
        });

    const outcome = await settle(delivery, verdict);
    if (outcome === "sent") summary.sent++;
    else if (outcome === "device_gone") summary.deviceGone++;
    else if (outcome === "abandoned") summary.abandoned++;
    else summary.failed++;
  }

  return summary;
}

/** What an operator needs to know about push without reading the table. */
export async function deliveryHealth() {
  const [devices, pending, failed, abandoned, sentToday] = await Promise.all([
    prisma.pushDevice.count({ where: { enabled: true, revokedAt: null } }),
    prisma.notificationDelivery.count({ where: { status: "PENDING" } }),
    prisma.notificationDelivery.count({ where: { status: "FAILED" } }),
    prisma.notificationDelivery.count({ where: { status: "ABANDONED" } }),
    prisma.notificationDelivery.count({
      where: { status: "SENT", deliveredAt: { gte: new Date(Date.now() - 86_400_000) } },
    }),
  ]);
  return {
    activeDevices: devices,
    pending, failed, abandoned, sentLast24h: sentToday,
    webPushConfigured: webPushConfigured(),
  };
}

export { isExpoToken };
