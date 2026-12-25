import { prisma } from "@/lib/prisma";
import type { ActorType, Prisma } from "@prisma/client";
import { logError } from "@/lib/observability";

/**
 * Append-only operational history for a booking.
 *
 * Nothing here updates or deletes. The table is the answer to "who moved this
 * order, when, and from what state", which `aiAgentLog` cannot give because it
 * is overwritten in place.
 */

/**
 * The permitted vocabulary.
 *
 * A union rather than a database enum so that adding an event never needs a
 * migration, while the call sites still cannot invent a name by accident.
 */
 type BookingEventName =
  | "CREATED"
  | "QUOTED"
  | "PAYMENT_INITIATED"
  | "PAYMENT_CONFIRMED"
  | "TEST_PAYMENT_CONFIRMED"
  | "PAYMENT_FAILED"
  | "MERCHANT_PREPARING"
  | "MERCHANT_READY"
  | "DISPATCH_OPENED"
  | "DRIVER_ASSIGNED"
  | "DRIVER_RELEASED"
  | "PICKUP_VERIFIED"
  | "TRIP_STARTED"
  | "DRIVER_ARRIVED"
  | "DELIVERY_VERIFIED"
  | "COLLECTION_CONFIRMED"
  | "COMPLETED"
  | "CANCELLED"
  | "HANDOVER_CODE_REISSUED"
  | "HANDOVER_CODE_REJECTED"
  | "SUPPORT_OPENED"
  | "CHAT_OPENED"
  | "CHAT_CLOSED"
  /// Someone tried to move the conversation off the platform. Worth seeing.
  | "CHAT_REDACTED"
  | "CHAT_REPORTED"
  | "CHAT_BLOCKED"
  /// An operator read a private thread. Reading someone's messages is an act,
  /// so it leaves a mark.
  | "CHAT_READ_BY_OPERATOR"
  /// Reward credit committed to, or taken off, an unpaid order.
  | "CREDIT_APPLIED"
  | "CREDIT_RELEASED"
  | "REFUND_REQUESTED"
  | "REFUND_SUCCEEDED"
  | "REFUND_FAILED";

 type BookingEventInput = {
  bookingId: string;
  event: BookingEventName;
  actorType: ActorType;
  actorId?: string | null;
  previousState?: string | null;
  nextState?: string | null;
  /** Operational context only. Never handover codes, secrets or card details. */
  metadata?: Prisma.InputJsonValue;
};

/**
 * Record what happened.
 *
 * For existing lifecycle transitions, a failure to write history must never undo the thing that actually happened,
 * so this logs and continues. Reconciliation reports bookings that reached a
 * paid or completed state with no events, which is how a silent audit failure
 * becomes visible rather than invisible. New reviewed bookings instead create
 * their CREATED event in the same transaction as the original booking and
 * immutable snapshot; that transaction must roll back if creation history fails.
 */
export async function recordBookingEvent(input: BookingEventInput) {
  try {
    return await prisma.bookingEvent.create({
      data: {
        bookingId: input.bookingId,
        event: input.event,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        previousState: input.previousState ?? null,
        nextState: input.nextState ?? null,
        metadata: input.metadata,
      },
    });
  } catch (e) {
    logError("[bookingEvent]", e, input.event, input.bookingId);
    return null;
  }
}

