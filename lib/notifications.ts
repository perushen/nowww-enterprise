import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import type { ServiceType } from "@/lib/service-types";

export type NotifyInput = {
  userId: string;
  title: string;
  body: string;
  type: string;
  data?: Prisma.InputJsonValue;
};

export async function createNotification(input: NotifyInput) {
  try {
    return await prisma.notification.create({
      data: {
        userId: input.userId,
        title: input.title,
        body: input.body,
        type: input.type,
        data: input.data ?? undefined,
      },
    });
  } catch (e) {
    console.error("[notify]", e);
    return null;
  }
}

export async function createNotifications(
  userIds: string[],
  payload: Omit<NotifyInput, "userId">,
) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return [];
  try {
    await prisma.notification.createMany({
      data: unique.map((userId) => ({
        userId,
        title: payload.title,
        body: payload.body,
        type: payload.type,
        data: payload.data ?? undefined,
      })),
    });
    return unique;
  } catch (e) {
    console.error("[notify many]", e);
    return [];
  }
}

/** Alert all ONLINE / BUSY captains of a new claimable job */
export async function notifyOnlineDrivers(opts: {
  bookingId: string;
  type: ServiceType | string;
  total: number;
  pickupLabel?: string;
}) {
  const drivers = await prisma.driver.findMany({
    where: { status: { in: ["ONLINE", "BUSY"] } },
    select: { userId: true },
  });
  const pickup = opts.pickupLabel ? ` · ${opts.pickupLabel}` : "";
  return createNotifications(
    drivers.map((d) => d.userId),
    {
      title: "New job available",
      body: `${opts.type} · R ${opts.total.toFixed(0)}${pickup}. Open captain app to accept.`,
      type: "JOB_REQUEST",
      data: { bookingId: opts.bookingId, bookingType: opts.type },
    },
  );
}

/** Alert merchants whose vertical matches the booking type */
export async function notifyMerchantsForOrder(opts: {
  bookingId: string;
  type: ServiceType | string;
  total: number;
}) {
  const vendors = await prisma.vendor.findMany({
    where: {
      services: { has: opts.type as never },
    },
    select: { userId: true, businessName: true },
  });

  // Always also ping all merchants if none match type (demo discovery)
  const targets =
    vendors.length > 0
      ? vendors
      : await prisma.vendor.findMany({
          take: 50,
          select: { userId: true, businessName: true },
        });

  return createNotifications(
    targets.map((v) => v.userId),
    {
      title: "New marketplace order",
      body: `${opts.type} order · R ${opts.total.toFixed(0)}. Check merchant demand.`,
      type: "ORDER_PLACED",
      data: { bookingId: opts.bookingId, bookingType: opts.type },
    },
  );
}

export async function notifyCustomer(opts: {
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
    data: opts.bookingId ? { bookingId: opts.bookingId } : undefined,
  });
}

/** Fan-out after a booking is created */
export async function fanoutBookingCreated(booking: {
  id: string;
  type: string;
  total: number;
  userId: string;
  pickup?: unknown;
  otpCode?: string | null;
}) {
  const pickup =
    booking.pickup &&
    typeof booking.pickup === "object" &&
    booking.pickup !== null &&
    "address" in booking.pickup
      ? String((booking.pickup as { address?: string }).address || "")
      : "";

  const isTripLike = ["RIDE", "DELIVERY", "GROCERY"].includes(booking.type);
  const isCommerce = [
    "GROCERY",
    "DELIVERY",
    "LIQUOR",
    "CANNABIS",
    "FASHION",
    "BEAUTY",
    "PHARMACY",
  ].includes(booking.type);

  const driverIds = isTripLike
    ? await notifyOnlineDrivers({
        bookingId: booking.id,
        type: booking.type,
        total: booking.total,
        pickupLabel: pickup,
      })
    : [];

  const merchantIds = isCommerce
    ? await notifyMerchantsForOrder({
        bookingId: booking.id,
        type: booking.type,
        total: booking.total,
      })
    : [];

  await notifyCustomer({
    userId: booking.userId,
    title: "Booking confirmed",
    body: booking.otpCode
      ? `${booking.type} created. Your handover OTP is ${booking.otpCode}. Keep it private until delivery.`
      : `${booking.type} created. Tracking is live.`,
    type: "BOOKING_CREATED",
    bookingId: booking.id,
  });

  return {
    driversNotified: driverIds.length,
    merchantsNotified: merchantIds.length,
    otp: booking.otpCode ?? null,
  };
}

/** Lifecycle alerts for assigned captain trips / deliveries */
export async function notifyBookingLifecycle(opts: {
  userId: string;
  bookingId: string;
  event: "ASSIGNED" | "IN_PROGRESS" | "ARRIVED" | "COMPLETED" | "CANCELLED";
  driverName?: string;
  otpCode?: string | null;
}) {
  const name = opts.driverName || "Your captain";
  const map: Record<
    typeof opts.event,
    { title: string; body: string; type: string }
  > = {
    ASSIGNED: {
      title: "Captain on the way",
      body: `${name} accepted your request. Live tracking is on.`,
      type: "DRIVER_ASSIGNED",
    },
    IN_PROGRESS: {
      title: "Trip started",
      body: `${name} is en route with you / your order.`,
      type: "TRIP_STARTED",
    },
    ARRIVED: {
      title: "Outside — share your OTP",
      body: opts.otpCode
        ? `${name} has arrived. Give them code ${opts.otpCode} only when you meet.`
        : `${name} is outside. Open tracking to confirm handover.`,
      type: "DRIVER_ARRIVED",
    },
    COMPLETED: {
      title: "Completed",
      body: "Thanks for riding with nowww. Rate your experience anytime.",
      type: "TRIP_COMPLETED",
    },
    CANCELLED: {
      title: "Cancelled",
      body: "This booking was cancelled. Book again anytime.",
      type: "BOOKING_CANCELLED",
    },
  };

  const payload = map[opts.event];
  return notifyCustomer({
    userId: opts.userId,
    title: payload.title,
    body: payload.body,
    type: payload.type,
    bookingId: opts.bookingId,
  });
}
