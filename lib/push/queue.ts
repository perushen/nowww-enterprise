import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendExpoPush, sendWebPush, isExpoToken, webPushConfigured } from "@/lib/push/transports";
import { evaluateDriverDocumentExpiry, expiryDocumentSelect } from "@/lib/driver-document-expiry";
import { freshLocation } from "@/lib/dispatch";
import { deliveryWithinServiceArea } from "@/lib/delivery-service-area";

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

/** Exponential backoff, capped. Attempt 1 waits a minute, attempt 5 waits ~16. */
export function backoffMs(attempts: number) {
  return Math.min(2 ** Math.max(0, attempts - 1), 16) * 60_000;
}

/** The delegates queuing needs: a transaction client or the client itself. */
type QueueDb = Pick<Prisma.TransactionClient, "pushDevice" | "notificationDelivery">;

/**
 * Queue a notification for every live device the recipient has.
 *
 * Queuing only writes rows: nothing is sent here, so a slow or unreachable push
 * service can never delay the request that created the notification.
 */
export async function queueNotificationDelivery(notificationId: string, userId: string, db: QueueDb = prisma) {
  // Minimal Prisma doubles used by route tests do not model push devices. In
  // production this delegate is always present; treating an absent optional
  // seam as "no registered devices" keeps inbox tests faithful and quiet.
  if (typeof (db as Partial<QueueDb>).pushDevice?.findMany !== "function") return 0;
  const devices = await db.pushDevice.findMany({
    where: { userId, enabled: true, revokedAt: null },
    select: { id: true, platform: true, token: true },
  });
  if (!devices.length) return 0;

  const result = await db.notificationDelivery.createMany({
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
  notification: { userId: string; title: string; body: string; type: string; data: unknown };
  device: { id: string; token: string; failureCount: number; enabled: boolean; revokedAt: Date | null; userId: string } | null;
};

/** Settle only the lease we claimed. A late worker cannot overwrite its successor. */
async function settle(delivery: DueDelivery, lease: Date, verdict: {
  ok: boolean; deviceGone: boolean; retryable: boolean; detail?: string;
}) {
  const attempts = delivery.attempts + 1;
  const exhausted = !verdict.retryable || attempts >= MAX_ATTEMPTS;
  const outcome = verdict.ok ? "sent" : verdict.deviceGone ? "device_gone" : exhausted ? "abandoned" : "failed";
  const result = await prisma.notificationDelivery.updateMany({
    where: { id: delivery.id, attempts: delivery.attempts, nextAttemptAt: lease, status: { in: ["PENDING", "FAILED"] } },
    data: {
      status: verdict.ok ? "SENT" : verdict.deviceGone || exhausted ? "ABANDONED" : "FAILED",
      attempts,
      deliveredAt: verdict.ok ? new Date() : null,
      nextAttemptAt: verdict.ok || verdict.deviceGone || exhausted ? null : new Date(Date.now() + backoffMs(attempts)),
      lastError: verdict.ok ? null : verdict.detail ?? "Delivery failed",
    },
  });
  if (!result.count) return "superseded";
  if (delivery.device) {
    // A response for an old registration must never revoke a new owner's device.
    await prisma.pushDevice.updateMany({
      where: { id: delivery.device.id, userId: delivery.notification.userId, token: delivery.device.token, enabled: true, revokedAt: null },
      data: verdict.ok ? { failureCount: 0, lastSeenAt: new Date() } : {
        failureCount: { increment: 1 },
        // Service outages and configuration errors do not mean a device died.
        ...(verdict.deviceGone ? { enabled: false, revokedAt: new Date() } : {}),
      },
    });
  }
  return outcome;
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
    take: Math.min(100, Math.max(1, Math.floor(take) || 50)),
    select: {
      id: true, attempts: true, channel: true,
      notification: { select: { userId: true, title: true, body: true, type: true, data: true } },
      device: { select: { id: true, token: true, failureCount: true, enabled: true, revokedAt: true, userId: true } },
    },
  })) as DueDelivery[];

  const summary = { sent: 0, failed: 0, abandoned: 0, deviceGone: 0 };

  async function processDelivery(delivery: DueDelivery) {
    const lease = new Date(Date.now() + 60_000);
    const claim = await prisma.notificationDelivery.updateMany({
      where: { id: delivery.id, attempts: delivery.attempts, status: { in: ["PENDING", "FAILED"] }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }] },
      // A bounded lease permits recovery if this worker dies during a send.
      data: { nextAttemptAt: lease },
    });
    if (!claim.count) return;

    async function abandon(detail: string) {
      const result = await prisma.notificationDelivery.updateMany({
        where: { id: delivery.id, attempts: delivery.attempts, nextAttemptAt: lease, status: { in: ["PENDING", "FAILED"] } },
        data: { status: "ABANDONED", lastError: detail, nextAttemptAt: null },
      });
      if (result.count) summary.abandoned++;
    }

    let expiresAt: Date | undefined;
    if(delivery.notification.type==="JOB_OFFER"||delivery.notification.type==="JOB_REQUEST"){
      const driver=await prisma.driver.findUnique({
        where:{userId:delivery.notification.userId},
        select:{approvalStatus:true,status:true,currentLat:true,currentLng:true,locationUpdatedAt:true,locationAccuracy:true,
          bookings:{where:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}},select:{id:true},take:1},
          user:{select:{documents:{select:expiryDocumentSelect}}}},
      });
      if(!driver||driver.approvalStatus!=="APPROVED"||driver.status!=="ONLINE"||driver.bookings.length||!freshLocation(driver)||!evaluateDriverDocumentExpiry(driver.user.documents).canReceiveNewJobs){
        await abandon("Driver is no longer eligible for new jobs");
        return;
      }
      const data=delivery.notification.data&&typeof delivery.notification.data==="object"&&!Array.isArray(delivery.notification.data)?delivery.notification.data as Record<string,unknown>:{};
      const booking=typeof data.bookingId==="string"&&data.bookingId?await prisma.booking.findUnique({
        where:{id:data.bookingId},
        select:{type:true,fulfillment:true,pickup:true,dropoff:true,aiAgentLog:true,status:true,paymentStatus:true,dispatchReady:true,driverId:true},
      }):null;
      // A queued alert does not preserve old coverage or an earlier available
      // assignment. Re-read current facts before contacting a push provider.
      if(!booking||booking.status!=="PENDING"||booking.paymentStatus!=="PAID"||!booking.dispatchReady||booking.driverId||booking.fulfillment!=="delivery"||!deliveryWithinServiceArea(booking,{lat:driver.currentLat,lng:driver.currentLng})){
        await abandon("Job is no longer available within the approved service area");
        return;
      }
    }
    if (delivery.notification.type === "JOB_OFFER") {
      const data = delivery.notification.data && typeof delivery.notification.data === "object"
        ? delivery.notification.data as Record<string, unknown> : {};
      const deadline = typeof data.expiresAt === "string" ? new Date(data.expiresAt) : null;
      if (!deadline || !Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now()) {
        await abandon("Job offer expired or deadline unavailable");
        return;
      }
      expiresAt = deadline;
      if (typeof data.bookingId !== "string" || !data.bookingId) {
        await abandon("Job offer booking unavailable");
        return;
      }
      {
        const offer = await prisma.dispatchOffer.findFirst({
          where: {
            bookingId: data.bookingId, status: "OFFERED", expiresAt: deadline,
            ...(typeof data.offerId === "string" && data.offerId ? { id: data.offerId } : {}),
            driver: { userId: delivery.notification.userId },
            booking: { status: "PENDING", paymentStatus: "PAID", dispatchReady: true, driverId: null, fulfillment: "delivery" },
          },
          select: { id: true },
        });
        // Match the original deadline too: a later wave must not revive an old
        // queued alert after the original offer was rejected or superseded.
        if (!offer) {
          await abandon("Job offer no longer available");
          return;
        }
      }
    }
    // Ownership can change after the batch was read. Fetch it again immediately
    // before sending; payloads remain generic even if sign-out races the send.
    delivery.device = delivery.device ? await prisma.pushDevice.findUnique({
      where: { id: delivery.device.id },
      select: { id: true, token: true, failureCount: true, enabled: true, revokedAt: true, userId: true },
    }) : null;
    if (!delivery.device || !delivery.device.enabled || delivery.device.revokedAt || delivery.device.userId !== delivery.notification.userId) {
      // The device was deleted out from under the delivery.
      await abandon("Device unavailable or ownership changed");
      return;
    }

    const verdict = delivery.channel === "WEB_PUSH"
      ? await sendWebPush(delivery.device.token, expiresAt)
      // A web endpoint queued as Expo, or the reverse, is a data fault rather
      // than a transport failure; the transport reports it as permanent.
      : await sendExpoPush(delivery.device.token, {
          title: delivery.notification.title,
          body: delivery.notification.body,
          // Decides the expiry and the Android channel: a message and a job offer
          // are not equally urgent and must not expire alike.
          type: delivery.notification.type,
          expiresAt,
          data: {
            type: delivery.notification.type,
            ...(delivery.notification.data && typeof delivery.notification.data === "object"
              ? (delivery.notification.data as Record<string, unknown>)
              : {}),
          },
        });

    const outcome = await settle(delivery, lease, verdict);
    if (outcome === "sent") summary.sent++;
    else if (outcome === "device_gone") summary.deviceGone++;
    else if (outcome === "abandoned") summary.abandoned++;
    else if (outcome === "failed") summary.failed++;
  }

  // Bound network concurrency so a slow provider neither serializes the queue
  // nor creates an unbounded burst. Each delivery is claimed only when a slot
  // becomes available, keeping its lease longer than the transport timeout.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(5, due.length) }, async () => {
    while (next < due.length) {
      const delivery = due[next++];
      await processDelivery(delivery);
    }
  }));
  return summary;
}

/**
 * How long a queued delivery may wait before the queue is considered stalled.
 *
 * The worker is scheduled far more often than this. A backlog older than this
 * does not mean a provider is slow — it means nothing is running the worker at
 * all, which is the one push failure that produces no errors anywhere.
 */
 const STALL_AFTER_SECONDS = 600;

/** What an operator needs to know about push without reading the table. */
export async function deliveryHealth(now = new Date()) {
  const [devices, pending, failed, abandoned, sentToday, oldest] = await Promise.all([
    prisma.pushDevice.count({ where: { enabled: true, revokedAt: null } }),
    prisma.notificationDelivery.count({ where: { status: "PENDING" } }),
    prisma.notificationDelivery.count({ where: { status: "FAILED" } }),
    prisma.notificationDelivery.count({ where: { status: "ABANDONED" } }),
    prisma.notificationDelivery.count({
      where: { status: "SENT", deliveredAt: { gte: new Date(now.getTime() - 86_400_000) } },
    }),
    // Due, not merely queued: a delivery waiting out its retry backoff is
    // working as designed and must not be reported as a stalled worker.
    prisma.notificationDelivery.findFirst({
      where: {
        status: { in: ["PENDING", "FAILED"] },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  const oldestDueAgeSeconds = oldest?.createdAt
    ? Math.max(0, Math.round((now.getTime() - new Date(oldest.createdAt).getTime()) / 1000))
    : null;
  return {
    activeDevices: devices,
    pending, failed, abandoned, sentLast24h: sentToday,
    webPushConfigured: webPushConfigured(),
    oldestDueAgeSeconds,
    // True when sends are waiting and nothing is collecting them.
    workerStalled: oldestDueAgeSeconds !== null && oldestDueAgeSeconds > STALL_AFTER_SECONDS,
  };
}

export { isExpoToken };
