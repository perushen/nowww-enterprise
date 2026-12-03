import { prisma } from "@/lib/prisma";
import { recordBookingEvent } from "@/lib/booking-events";
import { CHAT_BOOKING_SELECT } from "@/lib/chat-access";
import {
  conversationEligibility,
  ensureConversation,
  postSystemMessage,
  scheduleClosure,
  type ChatBooking,
} from "@/lib/chat";
import type { ConversationKind } from "@prisma/client";
import { logError } from "@/lib/observability";

/**
 * Where chat joins the lifecycle.
 *
 * Every function here swallows its own failures. A thread that could not be
 * opened must never undo an assignment, and a thread that could not be closed
 * must never undo a completion — chat is a convenience on top of the order, and
 * the order is the thing that has money in it.
 *
 * They are also all idempotent, so a retried handler or a sweep calling the same
 * function twice changes nothing the second time.
 */

async function bookingFor(bookingId: string) {
  return (await prisma.booking.findUnique({
    where: { id: bookingId },
    select: CHAT_BOOKING_SELECT,
  })) as unknown as ChatBooking | null;
}

async function open(bookingId: string, kind: ConversationKind, greeting: string) {
  try {
    const booking = await bookingFor(bookingId);
    if (!booking) return null;
    if (!conversationEligibility(booking, kind).ok) return null;

    const before = await prisma.conversation.findUnique({
      where: { bookingId_kind: { bookingId, kind } },
      select: { id: true },
    });

    const conversation = await ensureConversation(booking, kind);
    if (!conversation) return null;

    if (!before) {
      await postSystemMessage(conversation.id, greeting);
      await recordBookingEvent({
        bookingId,
        event: "CHAT_OPENED",
        actorType: "SYSTEM",
        metadata: { kind, opener: "lifecycle" },
      });
    }
    return conversation;
  } catch (e) {
    logError("[chat.open]", e, kind, bookingId);
    return null;
  }
}

/**
 * A General has the job, so the two of them can talk.
 *
 * Opened by the platform rather than waiting for someone to tap: the customer
 * should see the thread the moment there is a person on the way, and a driver at
 * a locked gate should not have to discover that chat exists.
 */
export async function openDriverChat(bookingId: string) {
  return open(
    bookingId,
    "CUSTOMER_DRIVER",
    "Your General can message you about this delivery here. Phone numbers and links are removed automatically.",
  );
}

/** The order is paid, so the store can ask about substitutions. */
export async function openMerchantChat(bookingId: string) {
  return open(
    bookingId,
    "CUSTOMER_MERCHANT",
    "You can message the store about this order here. Phone numbers and links are removed automatically.",
  );
}

/**
 * The job changed hands.
 *
 * The outgoing General loses the thread on their next request, because authority
 * is re-derived from the booking. What this adds is the part the customer needs:
 * an explanation in the thread, so a new name appearing is not a mystery.
 */
export async function driverLeftChat(bookingId: string) {
  try {
    await prisma.$transaction(async db => {
      // Release hooks run after commit. A replacement may already have accepted
      // by then: only revoke people absent from the current assignment.
      await db.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`;
      const booking = await db.booking.findUnique({ where: { id: bookingId }, select: CHAT_BOOKING_SELECT });
      const conversation = await db.conversation.findUnique({
        where: { bookingId_kind: { bookingId, kind: "CUSTOMER_DRIVER" } },
        include: { participants: true },
      });
      if (!conversation) return;
      await db.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${conversation.id} FOR UPDATE`;
      const departing = conversation.participants.filter(participant => participant.actorType === "DRIVER" &&
        !participant.leftAt && participant.userId !== booking?.driver?.userId);
      if (!departing.length) return;
      const now = new Date();
      for (const participant of departing) {
        await db.conversationParticipant.update({ where: { id: participant.id }, data: { leftAt: now } });
      }
      await postSystemMessage(conversation.id, booking?.driver
        ? "The General on this job changed. Your current General can continue the conversation here."
        : "This General released the job. We are finding another one — the new General will pick up the conversation from here.", db);
    });
  } catch (e) {
    logError("[chat.driverLeft]", e, bookingId);
  }
}

/**
 * The order is finished, so the thread starts closing.
 *
 * Not immediately: "you left it at the wrong door" arrives after the driver marks
 * the job done, and a thread that slams shut on completion pushes that
 * conversation into a support queue for no reason.
 */
export async function closeChatsForBooking(bookingId: string, reason: string) {
  try {
    const closed = await scheduleClosure(bookingId, reason);
    if (closed) {
      await recordBookingEvent({
        bookingId,
        event: "CHAT_CLOSED",
        actorType: "SYSTEM",
        metadata: { reason, threads: closed },
      });
    }
    return closed;
  } catch (e) {
    logError("[chat.close]", e, bookingId);
    return 0;
  }
}
