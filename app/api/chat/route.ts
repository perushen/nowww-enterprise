import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { recordBookingEvent } from "@/lib/booking-events";
import { chatAttachmentsEnabled } from "@/lib/pilot-config";
import { CHAT_BOOKING_SELECT } from "@/lib/chat-access";
import {
  CONVERSATION_KINDS,
  actorOnBooking,
  conversationEligibility,
  ensureConversation,
  isTerminalBooking,
  postSystemMessage,
  presenceBucket,
  type ChatBooking,
} from "@/lib/chat";
import type { ConversationKind } from "@prisma/client";
import { observed } from "@/lib/observed-route";
import { ValidationError, only, readJsonObject } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The inbox, and opening a thread.
 *
 * A thread is never created on request alone: `POST` names a booking, and the
 * booking decides whether those two people are in contact yet.
 */

/** Every thread this person is currently party to. */
const _get = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  try {
    const rows = await prisma.conversationParticipant.findMany({
      where: { userId: identity.userId, leftAt: null },
      orderBy: { conversation: { lastMessageAt: "desc" } },
      take: 30,
      include: {
        conversation: {
          include: {
            participants: true,
            booking: { select: CHAT_BOOKING_SELECT },
            messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
          },
        },
      },
    });

    // Authority is the booking's, not the row's. A driver released from a job
    // keeps their row for history and loses the thread here.
    const live = rows.filter((row) => {
      const booking = row.conversation.booking as unknown as ChatBooking | null;
      return booking ? Boolean(actorOnBooking(booking, identity.userId, row.conversation.kind)) : false;
    });

    const unread = await Promise.all(
      live.map((row) =>
        prisma.message.count({
          where: {
            conversationId: row.conversationId,
            senderId: { not: identity.userId },
            createdAt: {
              gte: row.joinedAt,
              ...(row.lastReadAt && row.lastReadAt > row.joinedAt ? { gt: row.lastReadAt } : {}),
            },
          },
        }),
      ),
    );

    const conversations = live.map((row, index) => {
      const other = row.conversation.participants.find((p) => p.userId !== identity.userId && !p.leftAt && actorOnBooking(row.conversation.booking as unknown as ChatBooking, p.userId, row.conversation.kind));
      // Dropped rather than shown when it predates this person joining, so a
      // preview cannot say what the thread itself would not.
      const newest = row.conversation.messages[0];
      const last = newest && newest.createdAt >= row.joinedAt ? newest : null;
      const booking = row.conversation.booking as unknown as ChatBooking;
      return {
        id: row.conversationId,
        bookingId: row.conversation.bookingId,
        kind: row.conversation.kind,
        status: row.conversation.status,
        closesAt: row.conversation.closesAt,
        lastMessageAt: row.conversation.lastMessageAt,
        unread: unread[index],
        muted: row.muted,
        counterpart: other
          ? {
              displayName: other.displayName,
              actorType: other.actorType,
              presence: presenceBucket(other.lastSeenAt),
            }
          : null,
        // Already redacted on the way in, so a preview cannot leak what a live
        // message would not.
        preview: last ? { body: last.body, kind: last.kind, mine: last.senderId === identity.userId } : null,
        booking: { id: booking.id, type: booking.type, status: booking.status, fulfillment: booking.fulfillment },
      };
    });

    return jsonOk({ conversations, attachmentsEnabled: chatAttachmentsEnabled() });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load your messages"), 500);
  }
}

/**
 * Open the thread for a booking, or return the one that is already there.
 *
 * Idempotent, so a client that taps twice, or two devices at once, get one
 * thread. The kind is requested rather than inferred, because a customer with a
 * merchant order and an assigned driver has two different conversations.
 */
const _post = async (req: Request) => {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: Record<string, unknown>;
  try {
    // A null body used to reach `body.bookingId` and become a 500 with a
    // reference. It is a malformed request, so it is a 400 that says so.
    body = await readJsonObject(req);
    only(body, ["bookingId", "kind"]);
  } catch (err) {
    if (err instanceof ValidationError) return jsonError(err.message, 400);
    throw err;
  }

  const limited = enforce(req, "chat", identity.userId);
  if (limited) return limited;

  const bookingId = typeof body.bookingId === "string" ? body.bookingId.trim() : "";
  const kind = String(body.kind || "").toUpperCase() as ConversationKind;
  if (!bookingId) return jsonError("bookingId required", 400);
  if (!CONVERSATION_KINDS.includes(kind as (typeof CONVERSATION_KINDS)[number])) {
    return jsonError("kind must be CUSTOMER_DRIVER or CUSTOMER_MERCHANT", 400);
  }

  try {
    const booking = (await prisma.booking.findUnique({
      where: { id: bookingId },
      select: CHAT_BOOKING_SELECT,
    })) as unknown as ChatBooking | null;
    // Not "forbidden": confirming the order exists is itself the leak.
    if (!booking) return jsonError("Order not found", 404);

    const actorType = actorOnBooking(booking, identity.userId, kind);
    if (!actorType) return jsonError("Order not found", 404);

    const eligible = conversationEligibility(booking, kind);
    if (!eligible.ok) return jsonError(eligible.reason, eligible.status);

    const existing = await prisma.conversation.findUnique({
      where: { bookingId_kind: { bookingId, kind } },
      select: { id: true },
    });

    const conversation = await ensureConversation(booking, kind);
    if (!conversation) return jsonError("This order has nobody to chat to yet.", 409);

    if (!existing) {
      await postSystemMessage(
        conversation.id,
        kind === "CUSTOMER_DRIVER"
          ? "You can message each other about this delivery. Phone numbers and links are removed automatically."
          : "You can message the store about this order. Phone numbers and links are removed automatically.",
      );
      await recordBookingEvent({
        bookingId,
        event: "CHAT_OPENED",
        actorType,
        actorId: identity.userId,
        metadata: { kind },
      });
    }

    // A finished order still gets its support window rather than a silent thread.
    if (isTerminalBooking(booking.status) && !conversation.closesAt) {
      const { scheduleClosure } = await import("@/lib/chat");
      await scheduleClosure(bookingId, `booking ${booking.status.toLowerCase()}`);
    }

    return existing
      ? jsonOk({ conversation: { id: conversation.id, kind, status: conversation.status } })
      : jsonCreated({ conversation: { id: conversation.id, kind, status: conversation.status } });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not open this chat"), 500);
  }
}

export const POST = observed("/api/chat", _post);

export const GET = observed("/api/chat", _get);
