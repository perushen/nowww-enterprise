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
  | "PAYMENT_FAILED"
  | "MERCHANT_PREPARING"
  | "MERCHANT_READY"
  | "SUBSTITUTION_OFFERED"
  | "SUBSTITUTION_ACCEPTED"
  | "SUBSTITUTION_DECLINED"
  | "SUBSTITUTION_EXPIRED"
  | "PARTIAL_FULFILMENT_PROPOSED"
  | "PARTIAL_FULFILMENT_APPROVED"
  | "PARTIAL_FULFILMENT_DECLINED"
  | "PARTIAL_REFUND_REQUESTED"
  | "PARTIAL_REFUND_PROVIDER_CONFIRMED"
  | "PARTIAL_REFUND_CONFIRMED"
  | "PARTIAL_REFUND_FAILED"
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
  | "REFUND_PROVIDER_CONFIRMED"
  | "REFUND_SUCCEEDED"
  | "REFUND_FAILED";

 type BookingEventInput = {
  bookingId: string;
  /** Stable business cause for retry-safe history within a transaction. */
  idempotencyKey?: string;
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
 * With a transaction client this is required history: a failed write rolls the
 * business change back. Standalone callers retain their best-effort behavior.
 */
export async function recordBookingEvent(input: BookingEventInput, tx?: Prisma.TransactionClient) {
  try {
    const data = {
      bookingId: input.bookingId,
      event: input.event,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      previousState: input.previousState ?? null,
      nextState: input.nextState ?? null,
      metadata: input.metadata,
    };
    const db = tx ?? prisma;
    if (input.idempotencyKey) {
      const id = `booking-event:${input.bookingId}:${input.idempotencyKey}`;
      return await db.bookingEvent.upsert({ where: { id }, create: { id, ...data }, update: {} });
    }
    return await db.bookingEvent.create({ data });
  } catch (e) {
    // Required history belongs to the business transaction: failure rolls it back.
    if (tx) throw e;
    logError("[bookingEvent]", e, input.event, input.bookingId);
    return null;
  }
}

