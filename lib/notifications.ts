import { after } from "next/server";
import { flushDeliveries, queueNotificationDelivery } from "@/lib/push/queue";
import { randomUUID } from "node:crypto";
import { nearPickup } from "@/lib/dispatch";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import type { ServiceType } from "@/lib/service-types";
import { logError } from "@/lib/observability";

 type NotifyInput = {
  userId: string;
  title: string;
  body: string;
  type: string;
  data?: Prisma.InputJsonValue;
};

/** The delegates this module writes through, in a transaction or without one. */
type NotificationTx = Pick<
  Prisma.TransactionClient,
  "notification" | "pushDevice" | "notificationDelivery"
>;

/** Production clients expose $transaction; the route test doubles do not. */
type MaybeTransactional = NotificationTx & {
  $transaction?: <T>(work: (tx: NotificationTx) => Promise<T>) => Promise<T>;
};

// Test seams use a minimal Prisma double; production always has $transaction.
// Keeping the fallback here preserves deterministic unit tests without weakening
// the real atomic inbox/outbox path.
async function withTransaction<T>(work: (tx: NotificationTx) => Promise<T>): Promise<T> {
  const client = prisma as unknown as MaybeTransactional;
  return typeof client.$transaction === "function"
    ? client.$transaction(work)
    : work(client);
}

/**
 * Send what was just queued once this response has gone, rather than waiting
 * for the scheduled worker.
 *
 * Queuing only writes rows, and the worker that sends them ran once a day
 * unless a five-minute sweep had been set up: a store or a General with the
 * tab closed heard about a paid order hours late. The queue keeps its
 * guarantees -- leases stop a delivery being sent twice -- and the worker
 * becomes the retry for whatever fails here. Outside a request (a script, a
 * test) there is nothing to send after, and the worker sends it as before.
 */
let flushPending = false;
function sendSoon(queued: number) {
  // One flush covers every delivery due when it starts, so while one is
  // waiting to run another adds nothing but load: a sweep that notified
  // dozens of people used to start dozens of whole-queue flushes at once.
  // It is cleared when the flush starts, so anything queued after that still
  // gets its own.
  if (!queued || flushPending) return;
  try {
    after(async () => {
      flushPending = false;
      try { await flushDeliveries(); } catch (e) { logError("[notify send]", e); }
    });
    flushPending = true;
  } catch {
    // Not inside a request.
  }
}

export async function createNotification(input: NotifyInput) {
  try {
    // Persist inbox and outbox together: a failed enqueue must not silently
    // leave a notification with no delivery work for the recovery worker.
    let queued = 0;
    const notification = await withTransaction(async (tx) => {
      const notification = await tx.notification.create({
        data: {
          userId: input.userId, title: input.title, body: input.body,
          type: input.type, data: input.data ?? undefined,
        },
      });
      queued = await queueNotificationDelivery(notification.id, input.userId, tx);
      return notification;
    });
    sendSoon(queued);
    return notification;
  } catch (e) {
    // Name and code only: Prisma puts the values it tried to write in the
    // message, and those are this person's notification text (POPIA).
    console.error("[notify]", input.type, e instanceof Error ? e.name : typeof e, String((e as { code?: unknown })?.code ?? ""));
    return null;
  }
}

export async function createNotifications(
  userIds: string[],
  payload: Omit<NotifyInput, "userId">,
) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return [];
  const rows = unique.map((userId) => ({
    id: randomUUID(), userId, title: payload.title, body: payload.body,
    type: payload.type, data: payload.data ?? undefined,
  }));
  try {
    let queued = 0;
    await withTransaction(async (tx) => {
      await tx.notification.createMany({ data: rows });
      // Exact IDs avoid picking up a concurrent event for the same recipients.
      for (const row of rows) queued += await queueNotificationDelivery(row.id, row.userId, tx);
    });
    sendSoon(queued);
    return unique;
  } catch (e) {
    console.error("[notify many]", payload.type, e instanceof Error ? e.name : typeof e, String((e as { code?: unknown })?.code ?? ""));
    return [];
  }
}

/** Notify only drivers currently eligible to claim this paid, ready job. */
export async function notifyOnlineDrivers(opts: {
  bookingId: string;
  type: ServiceType | string;
  total: number;
  pickupLabel?: string;
}) {
  const booking=await prisma.booking.findUnique({where:{id:opts.bookingId}});
  if(!booking || booking.status!=="PENDING" || booking.paymentStatus!=="PAID" || !booking.dispatchReady || booking.driverId || booking.fulfillment!=="delivery")return [];
  const point=booking.pickup as {lat?:number;lng?:number}|null;
  if(typeof point?.lat!=="number"||typeof point.lng!=="number"||!Number.isFinite(point.lat)||!Number.isFinite(point.lng))return [];
  const meta=booking.aiAgentLog as {productId?:string;transportCents?:number}|null;
  const drivers = (await prisma.driver.findMany({
    where:{approvalStatus:"APPROVED",status:"ONLINE",locationUpdatedAt:{gte:new Date(Date.now()-90000)},bookings:{none:{status:{in:["ASSIGNED","IN_PROGRESS","ARRIVED"]}}},...(booking.type==="RIDE"?{rideProduct:meta?.productId||"go"}:{})},
    select:{userId:true,currentLat:true,currentLng:true,locationUpdatedAt:true,locationAccuracy:true},
  })).filter(d=>nearPickup(d,{lat:point.lat!,lng:point.lng!}));
  const pickup = opts.pickupLabel ? ` · ${opts.pickupLabel}` : "";
  return createNotifications(
    drivers.map((d) => d.userId),
    {
      title: "New job available",
      body: `${booking.type}${pickup}. Open Admiral app to review the route and accept.`,
      type: "JOB_REQUEST",
      data: {
        bookingId: opts.bookingId,
        bookingType: opts.type,
        href: "/driver",
        audience: "GENERAL",
      },
    },
  );
}

/**
 * Alert only the merchant that owns this booking.
 *
 * A vertical-wide fan-out discloses one merchant order to every other merchant
 * in the same category, so an order without an authoritative `vendorId` has no
 * one to notify and is left for the operator queue instead.
 */
export async function notifyMerchantsForOrder(opts: {
  bookingId: string;
  type: ServiceType | string;
  total: number;
  merchantName?: string;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: opts.bookingId },
    select: { vendorId: true },
  });
  if (!booking?.vendorId) return [];
  const vendor = await prisma.vendor.findUnique({
    where: { id: booking.vendorId },
    select: { userId: true },
  });
  if (!vendor) return [];

  return createNotifications(
    [vendor.userId],
    {
      title: "New marketplace order",
      body: `${opts.type} · R ${opts.total.toFixed(0)}. Open merchant portal to prepare.`,
      type: "ORDER_PLACED",
      data: {
        bookingId: opts.bookingId,
        bookingType: opts.type,
        href: "/merchant",
        audience: "MERCHANT",
      },
    },
  );
}

export async function notifyCustomer(opts: {
  userId: string;
  title: string;
  body: string;
  type: string;
  bookingId?: string;
  href?: string;
}) {
  return createNotification({
    userId: opts.userId,
    title: opts.title,
    body: opts.body,
    type: opts.type,
    data: {
      ...(opts.bookingId ? { bookingId: opts.bookingId } : {}),
      href: opts.href || (opts.bookingId ? `/track/${opts.bookingId}` : "/orders"),
      audience: "CUSTOMER",
    },
  });
}

/** Notify a specific General (e.g. after accept) */
 async function notifyDriverUser(opts: {
  userId: string;
  title: string;
  body: string;
  type: string;
  bookingId?: string;
}) {
  return createNotification({
    userId: opts.userId,
    title: opts.title,
    body: opts.body,
    type: opts.type,
    data: {
      bookingId: opts.bookingId,
      href: "/driver",
      audience: "GENERAL",
    },
  });
}

const COMMERCE_TYPES = [
  "GROCERY",
  "DELIVERY",
  "LIQUOR",
  "CANNABIS",
  "FASHION",
  "BEAUTY",
  "PHARMACY",
];

const TRIP_TYPES = ["RIDE", "DELIVERY", "GROCERY", "LIQUOR", "CANNABIS", "FASHION", "BEAUTY", "PHARMACY"];

/** Lifecycle alerts for customers (+ merchants on commerce jobs) */
/**
 * What a store is told as one of its orders moves, in words. It used to read
 * "Order in progress" / "Booking app_canc… · IN_PROGRESS": the raw state and a
 * slice of an internal id. The reference matches the one on the store's console
 * (the last six characters).
 */
export function merchantLifecycleNotice(
  event: "ASSIGNED" | "IN_PROGRESS" | "ARRIVED" | "COMPLETED" | "CANCELLED",
  bookingId: string,
) {
  const ref = `Ref ${bookingId.slice(-6)}`;
  switch (event) {
    case "ASSIGNED": return { title: "An Admiral is coming", body: `${ref}: an Admiral accepted the delivery and is on the way to collect it.` };
    case "IN_PROGRESS": return { title: "Order collected", body: `${ref}: the order is on its way to the customer.` };
    case "ARRIVED": return { title: "At the customer", body: `${ref}: the Admiral has arrived with the order.` };
    case "COMPLETED": return { title: "Order complete", body: `${ref}: the order was handed over.` };
    case "CANCELLED": return { title: "Order cancelled", body: `${ref}: this order was cancelled. Don't hand it over.` };
  }
}

export async function notifyBookingLifecycle(opts: {
  userId: string;
  bookingId: string;
  event: "ASSIGNED" | "IN_PROGRESS" | "ARRIVED" | "COMPLETED" | "CANCELLED";
  driverName?: string;
  otpCode?: string | null;
  bookingType?: string;
  driverUserId?: string;
  /** Who cancelled, for the General's message. The customer unless said otherwise. */
  cancelledBy?: "customer" | "operator";
  /** The cancelled order had been paid, so the customer is owed a refund and should hear about it. */
  refund?: boolean;
}) {
  const name = opts.driverName || "Your Admiral";
  const map: Record<
    typeof opts.event,
    { title: string; body: string; type: string }
  > = {
    ASSIGNED: {
      title: "Admiral assigned",
      body: `${name} accepted your request. Live tracking is on.`,
      type: "DRIVER_ASSIGNED",
    },
    IN_PROGRESS: {
      title: "On the move",
      body: `${name} is en route with you / your order.`,
      type: "TRIP_STARTED",
    },
    ARRIVED: {
      title: "Outside - share your OTP",
      body: opts.otpCode
        ? `${name} has arrived. Give them code ${opts.otpCode} only when you meet.`
        : `${name} is outside. Open tracking to confirm handover.`,
      type: "DRIVER_ARRIVED",
    },
    COMPLETED: {
      title: "Completed",
      body: "Thanks for using nowww.",
      type: "TRIP_COMPLETED",
    },
    CANCELLED: {
      title: "Cancelled",
      // A refund is requested, not received: the customer's bank decides when
      // it shows, so this never says the money is back.
      body: opts.refund
        ? "This booking was cancelled. We've requested a refund to your payment method; your bank decides when it shows on your statement."
        : "This booking was cancelled. Book again anytime.",
      type: "BOOKING_CANCELLED",
    },
  };

  const payload = map[opts.event];
  await notifyCustomer({
    userId: opts.userId,
    title: payload.title,
    body: payload.body,
    type: payload.type,
    bookingId: opts.bookingId,
  });

  // Keep stores in the loop on commerce lifecycle
  if (opts.bookingType && COMMERCE_TYPES.includes(opts.bookingType)) {
    const merchantId=(await prisma.booking.findUnique({where:{id:opts.bookingId}}))?.vendorId;
    const vendors = merchantId ? await prisma.vendor.findMany({
      where: { id: merchantId },
      select: { userId: true },
      take: 1,
    }) : [];
    if (vendors.length) {
      await createNotifications(
        vendors.map((v) => v.userId),
        {
          ...merchantLifecycleNotice(opts.event, opts.bookingId),
          type: `MERCHANT_${opts.event}`,
          data: {
            bookingId: opts.bookingId,
            href: "/merchant",
            audience: "MERCHANT",
          },
        },
      );
    }
  }

  // Keep the assigned General in the loop
  if (opts.driverUserId) {
    if (opts.event === "ASSIGNED") {
      await notifyDriverUser({
        userId: opts.driverUserId,
        title: "Job accepted",
        body: "Navigate to pickup. Mark arrived, then collect OTP to complete.",
        type: "JOB_ACCEPTED",
        bookingId: opts.bookingId,
      });
    } else if (opts.event === "CANCELLED") {
      await notifyDriverUser({
        userId: opts.driverUserId,
        title: "Job cancelled",
        body: opts.cancelledBy === "operator"
          ? "NOWWW cancelled this booking. You are free for new jobs."
          : "The customer cancelled this booking. You are free for new jobs.",
        type: "JOB_CANCELLED",
        bookingId: opts.bookingId,
      });
    } else if (opts.event === "COMPLETED") {
      await notifyDriverUser({
        userId: opts.driverUserId,
        title: "Trip completed",
        body: "Earnings updated. Stay online for the next request.",
        type: "JOB_COMPLETED",
        bookingId: opts.bookingId,
      });
    }
  }
}

/**
 * After Stripe / demo payment settles — alert all three ecosystems.
 * Generals get a "paid job" bump; merchants get prepare-now; customer gets receipt.
 */
export async function notifyPaymentReceived(opts: {
  bookingId: string;
  userId: string;
  type: string;
  total: number;
  provider?: string | null;
  commerce?: unknown;
}) {
  const commerce = opts.commerce as { source?: string; vendorId?: string; fulfillment?: string } | null;
  if (commerce?.source === "noah-commerce") {
    const vendor = commerce.vendorId ? await prisma.vendor.findUnique({ where: { id: commerce.vendorId }, select: { userId: true } }) : null;
    await notifyCustomer({ userId: opts.userId, title: "Order paid", body: "Payment received. Follow your order here as the store prepares it.", type: "PAYMENT_RECEIVED", bookingId: opts.bookingId, href: `/track/${opts.bookingId}` });
    if (vendor) await createNotification({ userId: vendor.userId, title: "Paid order", body: "A customer has paid. Open your merchant portal to prepare their items.", type: "ORDER_PAID", data: { bookingId: opts.bookingId, href: "/merchant" } });
    return;
  }
  if(commerce?.source==="transport"){
    await notifyCustomer({userId:opts.userId,bookingId:opts.bookingId,title:"Payment confirmed",body:"Your transport request is available to nearby Admirals. Follow assignment in Orders.",type:"PAYMENT_RECEIVED"});
    await notifyOnlineDrivers({bookingId:opts.bookingId,type:opts.type,total:opts.total});
    return;
  }
  const providerLabel =
    opts.provider === "stripe"
      ? "card"
      : opts.provider === "demo"
        ? "demo"
        : "payment";

  await notifyCustomer({
    userId: opts.userId,
    title: "Payment confirmed",
    body: `R ${opts.total.toFixed(0)} received via ${providerLabel}. Tracking is live.`,
    type: "PAYMENT_RECEIVED",
    bookingId: opts.bookingId,
  });

  const isTripLike = TRIP_TYPES.includes(opts.type);
  const isCommerce = COMMERCE_TYPES.includes(opts.type);

  // Dispatch fan-out goes through the eligibility filter, never to every driver:
  // notifyOnlineDrivers re-reads the booking and only reaches approved-radius,
  // fresh-GPS, unassigned drivers of the right vehicle category.
  if (isTripLike) {
    await notifyOnlineDrivers({
      bookingId: opts.bookingId,
      type: opts.type,
      total: opts.total,
    });
  }

  // Merchant fan-out is scoped to the booking owner for the same reason.
  if (isCommerce) {
    await notifyMerchantsForOrder({
      bookingId: opts.bookingId,
      type: opts.type,
      total: opts.total,
    });
  }
}

/**
 * Tell the operators. In production an operator is whoever ADMIN_EMAILS names
 * (lib/auth/admin.ts), whose account role may well be USER; locally it is the
 * ADMIN role. Both are asked for, so the message reaches whoever runs the desk.
 */
export async function notifyOperators(payload: Omit<NotifyInput, "userId">) {
  const { adminEmails } = await import("@/lib/auth/admin");
  const emails = adminEmails();
  const operators = await prisma.user.findMany({
    where: { OR: [{ role: "ADMIN" }, ...(emails.length ? [{ email: { in: emails } }] : [])] },
    select: { id: true },
    take: 50,
  });
  return createNotifications(operators.map((o) => o.id), payload);
}
