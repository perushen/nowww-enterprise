import type { BookingStatus } from "@prisma/client";

/**
 * The one place that says which lifecycle moves are legal.
 *
 * Transition rules were previously implied by conditional writes scattered
 * across route handlers, so the rules could only be discovered by reading every
 * handler and could disagree with each other. The conditional writes stay —
 * they are what makes a concurrent move safe — but what is *permitted* is
 * declared here and asserted before the write.
 */

/** Merchant fulfilment runs alongside the trip, not inside it. */
 type MerchantStatus =
  | "NOT_REQUIRED"
  | "AWAITING_PAYMENT"
  | "PENDING"
  | "PREPARING"
  | "READY"
  | "REJECTED";

const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  // A paid order waits here until a driver claims it, or a collection order is
  // moved along by the merchant.
  PENDING: ["ASSIGNED", "IN_PROGRESS", "ARRIVED", "CANCELLED"],
  // A driver may release a job back to the pool.
  ASSIGNED: ["IN_PROGRESS", "PENDING", "CANCELLED"],
  IN_PROGRESS: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["COMPLETED", "CANCELLED"],
  // Terminal.
  COMPLETED: [],
  CANCELLED: [],
};

const MERCHANT_TRANSITIONS: Record<MerchantStatus, MerchantStatus[]> = {
  NOT_REQUIRED: [],
  AWAITING_PAYMENT: ["PENDING"],
  PENDING: ["PREPARING", "REJECTED"],
  PREPARING: ["READY", "REJECTED"],
  READY: [],
  REJECTED: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus) {
  return BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canMerchantTransition(from: string, to: string) {
  return MERCHANT_TRANSITIONS[from as MerchantStatus]?.includes(to as MerchantStatus) ?? false;
}

export function isTerminal(status: BookingStatus) {
  return BOOKING_TRANSITIONS[status]?.length === 0;
}

/**
 * Whether a booking may be dispatched to drivers at all.
 *
 * Payment first, then merchant readiness where a merchant is involved. Both are
 * server-side facts; neither is ever taken from the client.
 */
export function isDispatchable(booking: {
  status: BookingStatus;
  paymentStatus: string;
  dispatchReady: boolean;
  driverId: string | null;
  fulfillment: string;
}) {
  return (
    booking.status === "PENDING" &&
    booking.paymentStatus === "PAID" &&
    booking.dispatchReady &&
    !booking.driverId &&
    booking.fulfillment === "delivery"
  );
}

/** The state a driver action moves a booking into, or null if the action is unknown. */
export function driverActionTarget(action: string): { from: BookingStatus; to: BookingStatus } | null {
  switch (action) {
    case "accept":
      return { from: "PENDING", to: "ASSIGNED" };
    case "start":
      return { from: "ASSIGNED", to: "IN_PROGRESS" };
    case "arrive":
      return { from: "IN_PROGRESS", to: "ARRIVED" };
    case "complete":
      return { from: "ARRIVED", to: "COMPLETED" };
    case "cancel":
      return { from: "ASSIGNED", to: "PENDING" };
    default:
      return null;
  }
}
