import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { recordBookingEvent } from "@/lib/booking-events";
import { chatAttachmentsEnabled, chatConfig } from "@/lib/pilot-config";
import { loadThread } from "@/lib/chat-access";
import {
  CANNED_MESSAGES,
  conversationEligibility,
  ChatSendError,
  sendChatMessage,
  postingState,
  projectMessage,
} from "@/lib/chat";
import { ChatRequestError, readChatRequest } from "@/lib/chat-request";
import type { ChatSendInput } from "@/lib/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * One thread: reading it, writing to it, and the small states around it.
 *
 * The policy that matters is in `lib/chat.ts`. What this file adds is that every
 * refusal a stranger can provoke is a 404, and that nothing in a response
 * identifies the person on the other side beyond a first name.
 */

const POLICY_NOTE =
  "Phone numbers, email addresses and links are removed from messages. Keep NOWWW orders on NOWWW — it is the only way support can see what happened.";

/** Read the thread. Paginated backwards, because a chat is read from the end. */
export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  // Polling reads this often; the ceiling only stops a client looping.
  const limited = enforce(req, "chatPresence", identity.userId);
  if (limited) return limited;

  try {
    return await prisma.$transaction(async db => {
      const reference = await db.conversation.findUnique({ where: { id }, select: { bookingId: true } });
      if (!reference) return jsonError("Conversation not found", 404);
      // A release/reassignment cannot commit between authorization and history.
      await db.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${reference.bookingId} FOR UPDATE`;
      await db.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} FOR UPDATE`;
      const thread = await loadThread(id, identity.userId, db);
      if (!thread) return jsonError("Conversation not found", 404);

      const url = new URL(req.url);
      // The configured page size is the default; a client may ask for less, and the
      // ceiling stops it asking for the whole history in one request.
      const { pageSize } = chatConfig();
      const limit = Math.min(Math.max(Math.floor(Number(url.searchParams.get("limit"))) || pageSize, 1), 100);
      // A message id, not a timestamp. Two messages can land in the same
      // millisecond, and a time-based cursor would then either repeat that batch or
      // skip past it — keyset on the id cannot do either.
      const before = url.searchParams.get("before")?.trim() || null;

      if (before) {
        const cursor = await db.message.findUnique({ where: { id: before }, select: { conversationId: true, createdAt: true } });
        if (!cursor || cursor.conversationId !== id || cursor.createdAt < thread.me.joinedAt) {
          return jsonError("Message cursor not found", 404);
        }
      }
      const page = await db.message.findMany({
        where: {
          conversationId: id,
          // The floor, not a filter a client can lift: a General who took the job
          // over never sees what was said before they had it.
          createdAt: { gte: thread.me.joinedAt },
        },
        // The id breaks a tie in the timestamp, so the order is total.
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(before ? { cursor: { id: before }, skip: 1 } : {}),
        take: limit + 1,
        select: {
          id: true, senderId: true, senderType: true, kind: true,
          body: true, redacted: true, createdAt: true,
        },
    });

    const hasMore = page.length > limit;
    const window = hasMore ? page.slice(0, limit) : page;
    const messages = window
      .slice()
      .reverse()
      .map((m) => projectMessage(m, identity.userId, thread.counterpart?.lastReadAt ?? null));

    // Looking at a thread is presence. It is not a read receipt: that is an
    // explicit act, so a background poll cannot claim someone saw a message.
    await db.conversationParticipant.update({
      where: { id: thread.me.id },
      data: { lastSeenAt: new Date() },
    });

    const posting = postingState(thread.conversation);
    const eligibility = conversationEligibility(thread.booking, thread.conversation.kind);

    return jsonOk({
      conversation: {
        id: thread.conversation.id,
        bookingId: thread.conversation.bookingId,
        kind: thread.conversation.kind,
        status: thread.conversation.status,
        closesAt: thread.conversation.closesAt,
        canPost: eligibility.ok && posting.ok && !thread.me.blockedAt && !thread.counterpart?.blockedAt,
        reason: !eligibility.ok ? eligibility.reason : posting.ok
          ? thread.me.blockedAt
            ? "You blocked this chat. Support can still help you."
            : thread.counterpart?.blockedAt
              ? "This chat is closed. Support can still help you."
              : undefined
          : posting.reason,
        flagged: Boolean(thread.conversation.flaggedAt),
      },
      me: { actorType: thread.actorType, displayName: thread.me.displayName, muted: thread.me.muted, historyFrom: thread.me.joinedAt },
      counterpart: thread.counterpart
        ? {
            displayName: thread.counterpart.displayName,
            actorType: thread.counterpart.actorType,
            presence: thread.counterpart.presence,
            typing: thread.counterpart.typing,
          }
        : null,
      booking: {
        id: thread.booking.id,
        type: thread.booking.type,
        status: thread.booking.status,
        fulfillment: thread.booking.fulfillment,
      },
      messages,
      // The oldest message in this page is the cursor for the page before it.
      nextBefore: hasMore && window.length ? window[window.length - 1].id : null,
      hasMore,
      canned: CANNED_MESSAGES[thread.actorType] ?? [],
      attachmentsEnabled: chatAttachmentsEnabled(),
      policy: POLICY_NOTE,
    });
    });
  } catch (err) {
    console.error("[chat.read]", err instanceof Error ? err.name : typeof err);
    return jsonError("Could not load this chat", 500);
  }
}

/** Send a message: either typed, or one of ours. */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const limited = enforce(req, "chat", identity.userId, "Slow down — too many messages at once.");
  if (limited) return limited;
  let body: ChatSendInput;
  try { body = await readChatRequest(req, ["body", "cannedId", "attachment", "clientMessageId"]); }
  catch (error) {
    return jsonError(error instanceof ChatRequestError ? error.message : "Invalid JSON", error instanceof ChatRequestError ? error.status : 400);
  }

  try {
    const result = await sendChatMessage(id, identity.userId, body);
    const payload = {
      message: result.message,
      ...(result.redacted
        ? { notice: "Contact details were removed from your message. Keep this order on NOWWW so support can see it." }
        : {}),
    };
    return result.replayed ? jsonOk(payload) : jsonCreated(payload);
  } catch (err) {
    if (err instanceof ChatSendError) return jsonError(err.message, err.status);
    // Database errors can quote the attempted transcript. Keep storage details
    // out of both the response and logs; only the error class/code is needed.
    console.error("[chat.send]", err instanceof Error ? err.name : typeof err, String((err as { code?: unknown })?.code ?? ""));
    return jsonError("Could not send that message", 500);
  }
}

/** Read receipts, typing, mute and block. */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { action?: unknown };
  try { body = await readChatRequest(req, ["action"]); }
  catch (error) {
    return jsonError(error instanceof ChatRequestError ? error.message : "Invalid JSON", error instanceof ChatRequestError ? error.status : 400);
  }

  const action = String(body.action || "").toLowerCase();
  const limited = enforce(req, action === "block" ? "chat" : "chatPresence", identity.userId);
  if (limited) return limited;

  try {
    return await prisma.$transaction(async db => {
      const reference = await db.conversation.findUnique({ where: { id }, select: { bookingId: true } });
      if (!reference) return jsonError("Conversation not found", 404);
      await db.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${reference.bookingId} FOR UPDATE`;
      await db.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} FOR UPDATE`;
      const thread = await loadThread(id, identity.userId, db);
      if (!thread) return jsonError("Conversation not found", 404);

      const now = new Date();

      switch (action) {
        case "read":
          await db.conversationParticipant.update({
            where: { id: thread.me.id },
            data: { lastReadAt: now, lastSeenAt: now },
          });
          return jsonOk({ ok: true, lastReadAt: now });

        case "typing": {
          // Refused on a closed thread so a typing indicator cannot suggest a
          // reply is coming when no reply can be sent.
          const posting = postingState(thread.conversation, now);
          if (!posting.ok) return jsonError(posting.reason, posting.status);
          const typingUntil = new Date(now.getTime() + chatConfig().typingSeconds * 1000);
          await db.conversationParticipant.update({
            where: { id: thread.me.id },
            data: { typingUntil, lastSeenAt: now },
          });
          return jsonOk({ ok: true });
        }

        case "mute":
        case "unmute":
          await db.conversationParticipant.update({
            where: { id: thread.me.id },
            data: { muted: action === "mute" },
          });
          return jsonOk({ ok: true, muted: action === "mute" });

        /**
         * Blocking, in a world where the other person is bringing your dinner.
         *
         * A social block just hides someone. Here the delivery still has to happen,
         * so blocking closes the thread for both sides and tells an operator, which
         * is the only outcome that both stops the messages and keeps the order
         * answerable. Nothing is announced in the thread.
         */
        case "block": {
          await db.conversationParticipant.update({
            where: { id: thread.me.id },
            data: { blockedAt: now, muted: true },
          });
          await db.conversation.update({
            where: { id },
            data: { status: "CLOSED", closedAt: now, closedReason: "blocked by participant", flaggedAt: thread.conversation.flaggedAt ?? now },
          });
          await recordBookingEvent({
            bookingId: thread.conversation.bookingId,
            event: "CHAT_BLOCKED",
            actorType: thread.actorType,
            actorId: identity.userId,
            metadata: { kind: thread.conversation.kind },
          }, db);
          return jsonOk({
            ok: true,
            blocked: true,
            notice: "This chat is closed and an operator has been told. Open a support case if you need help with the order.",
          });
        }

        default:
          return jsonError("action must be read, typing, mute, unmute or block", 400);
      }
    });
  } catch (err) {
    console.error("[chat.update]", err instanceof Error ? err.name : typeof err);
    return jsonError("Could not update this chat", 500);
  }
}
