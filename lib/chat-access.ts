import { prisma } from "@/lib/prisma";
import { actorOnBooking, presenceBucket, isTyping, type ChatBooking } from "@/lib/chat";
import type { ActorType, ConversationKind, Prisma } from "@prisma/client";

/**
 * Loading a thread, and deciding whether this person may see it.
 *
 * Kept apart from `lib/chat.ts` so the rule is in one readable place: a thread is
 * reachable because the booking still says so. The participant row contributes
 * read state and a display name and nothing else.
 *
 * Every refusal is a 404, never a 403. A 403 on someone else's thread confirms
 * that the thread — and therefore the order behind it — exists.
 */

const BOOKING_SELECT = {
  id: true,
  userId: true,
  status: true,
  paymentStatus: true,
  type: true,
  fulfillment: true,
  vendorId: true,
  driverId: true,
  user: { select: { name: true } },
  vendor: { select: { userId: true, businessName: true } },
  driver: { select: { userId: true, user: { select: { name: true } } } },
} as const;

export const CHAT_BOOKING_SELECT = BOOKING_SELECT;

 type ThreadView = {
  conversation: {
    id: string;
    bookingId: string;
    kind: ConversationKind;
    status: string;
    closesAt: Date | null;
    flaggedAt: Date | null;
    lastMessageAt: Date | null;
  };
  booking: ChatBooking;
  actorType: ActorType;
  me: {
    id: string;
    displayName: string;
    /// Nothing written before this is shown to this person.
    joinedAt: Date;
    lastReadAt: Date | null;
    muted: boolean;
    blockedAt: Date | null;
  };
  counterpart: {
    userId: string;
    displayName: string;
    actorType: ActorType;
    presence: "now" | "recent" | "away";
    typing: boolean;
    lastReadAt: Date | null;
    blockedAt: Date | null;
  } | null;
};

/**
 * Resolve a thread for a viewer.
 *
 * Returns null when the thread does not exist or when this person is not
 * currently party to the booking behind it — a driver released from the job an
 * instant ago included.
 */
export async function loadThread(conversationId: string, userId: string, db: Prisma.TransactionClient = prisma): Promise<ThreadView | null> {
  const conversation = await db.conversation.findUnique({
    where: { id: conversationId },
    include: {
      participants: true,
      booking: { select: BOOKING_SELECT },
    },
  });
  if (!conversation?.booking) return null;

  const booking = conversation.booking as unknown as ChatBooking;
  const actorType = actorOnBooking(booking, userId, conversation.kind);
  if (!actorType) return null;

  const mine = conversation.participants.find((p) => p.userId === userId);
  // A thread whose participant row is missing is a bug rather than a denial, but
  // it must not become an unattributed read either.
  if (!mine || mine.leftAt) return null;

  const other = conversation.participants.find((p) => p.userId !== userId && !p.leftAt && actorOnBooking(booking, p.userId, conversation.kind)) ?? null;

  return {
    conversation: {
      id: conversation.id,
      bookingId: conversation.bookingId,
      kind: conversation.kind,
      status: conversation.status,
      closesAt: conversation.closesAt,
      flaggedAt: conversation.flaggedAt,
      lastMessageAt: conversation.lastMessageAt,
    },
    booking,
    actorType,
    me: {
      id: mine.id,
      displayName: mine.displayName,
      joinedAt: mine.joinedAt,
      lastReadAt: mine.lastReadAt,
      muted: mine.muted,
      blockedAt: mine.blockedAt,
    },
    counterpart: other
      ? {
          userId: other.userId,
          displayName: other.displayName,
          actorType: other.actorType,
          presence: presenceBucket(other.lastSeenAt),
          typing: isTyping(other.typingUntil),
          lastReadAt: other.lastReadAt,
          blockedAt: other.blockedAt,
        }
      : null,
  };
}
