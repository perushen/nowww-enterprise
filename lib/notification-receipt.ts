import { prisma } from "@/lib/prisma";

/**
 * Proof that this deployment has actually told somebody something.
 *
 * WHAT THIS REPLACES. `/api/health` published four booleans under
 * `liveNotifications` — `inAppPolling`, `toastFanout`, `paymentAlerts` and
 * `merchantAck` — all hardcoded `true`. `scripts/pilot-ready.ts` gated on all
 * four at **blocker** severity, under the label "Live notification stack
 * declared". A blocker gate reading four constants cannot fail, so the go/no-go
 * tool reported the notification stack as verified on a deployment that had
 * never sent a notification to anybody.
 *
 * That is the fault class this codebase has already removed twice, and the
 * remedy is the same one: count rows instead of asserting properties.
 *
 * `inAppPolling` and `toastFanout` are not replaced, because a server cannot
 * observe them — they are claims about a browser, and a `true` written on the
 * server was never evidence of either. What matters is downstream of both
 * anyway: whether a person was told. That is what is counted here.
 *
 * Every function fails to `null` rather than throwing. Health is the endpoint
 * an operator reaches for when things are broken, and it should degrade to
 * "unknown" rather than 500 alongside whatever else is failing.
 */

/** Notification types that mean a customer was told about their money. */
const PAYMENT_TYPES = ["PAYMENT_RECEIVED", "ORDER_PAID", "PAYMENT_FAILED"];

/** Notification types that mean a merchant answered for an order. */
const MERCHANT_TYPES = ["MERCHANT_ACCEPTED", "MERCHANT_READY"];

async function lastNotificationAt(types?: string[]): Promise<Date | null> {
  try {
    const row = await prisma.notification.findFirst({
      where: types ? { type: { in: types } } : undefined,
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  } catch {
    return null;
  }
}

/**
 * When a push was last actually accepted by a provider.
 *
 * `SENT` rather than created: a queued delivery is an intention, and the whole
 * reason this module exists is that an intention was being reported as a fact.
 */
async function lastPushDeliveredAt(): Promise<Date | null> {
  try {
    const row = await prisma.notificationDelivery.findFirst({
      where: { status: "SENT", deliveredAt: { not: null } },
      orderBy: { deliveredAt: "desc" },
      select: { deliveredAt: true },
    });
    return row?.deliveredAt ?? null;
  } catch {
    return null;
  }
}

export type NotificationEvidence = {
  /** True once this deployment has created any notification at all. */
  proven: boolean;
  /** The most recent notification of any kind. */
  lastAt: string | null;
  /** The most recent notification telling a customer about their money. */
  paymentAlertLastAt: string | null;
  /** The most recent notification carrying a merchant's answer. */
  merchantAckLastAt: string | null;
  /**
   * The most recent push a provider accepted. Null is normal before any device
   * is registered, so it is reported rather than gated on.
   */
  pushDeliveredLastAt: string | null;
};

/** What can be shown, from rows, about notifications actually going out. */
export async function notificationEvidence(): Promise<NotificationEvidence> {
  const [lastAt, payment, merchant, push] = await Promise.all([
    lastNotificationAt(),
    lastNotificationAt(PAYMENT_TYPES),
    lastNotificationAt(MERCHANT_TYPES),
    lastPushDeliveredAt(),
  ]);

  return {
    proven: lastAt !== null,
    lastAt: lastAt?.toISOString() ?? null,
    paymentAlertLastAt: payment?.toISOString() ?? null,
    merchantAckLastAt: merchant?.toISOString() ?? null,
    pushDeliveredLastAt: push?.toISOString() ?? null,
  };
}
