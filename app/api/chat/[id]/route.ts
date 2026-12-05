import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { recordBookingEvent } from "@/lib/booking-events";
import { createNotification } from "@/lib/notifications";
import { chatAttachmentsEnabled, chatConfig } from "@/lib/pilot-config";
import { loadThread } from "@/lib/chat-access";
import {
  CANNED_MESSAGES,
  appendMessage,
  cannedFor,
  conversationEligibility,
  postingState,
  projectMessage,
  redactContactDetails,
} from "@/lib/chat";
import type { MessageKind } from "@prisma/client";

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
    const thread = await loadThread(id, identity.userId);
    if (!thread) return jsonError("Conversation not found", 404);

    const url = new URL(req.url);
    // The configured page size is the default; a client may ask for less, and the
    // ceiling stops it asking for the whole history in one request.
    const { pageSize } = chatConfig();
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || pageSize, 1), 100);
    // A message id, not a timestamp. Two messages can land in the same
    // millisecond, and a time-based cursor would then either repeat that batch or
    // skip past it — keyset on the id cannot do either.
    const before = url.searchParams.get("before")?.trim() || null;

    const page = await prisma.message.findMany({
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
    await prisma.conversationParticipant.update({
      where: { id: thread.me.id },
      data: { lastSeenAt: new Date() },
    });

    const posting = postingState(thread.conversation);

    return jsonOk({
      conversation: {
        id: thread.conversation.id,
        bookingId: thread.conversation.bookingId,
        kind: thread.conversation.kind,
        status: thread.conversation.status,
        closesAt: thread.conversation.closesAt,
        canPost: posting.ok && !thread.me.blockedAt && !thread.counterpart?.blockedAt,
        reason: posting.ok
          ? thread.me.blockedAt
            ? "You blocked this chat. Support can still help you."
            : thread.counterpart?.blockedAt
              ? "This chat is closed. Support can still help you."
              : undefined
          : posting.reason,
        flagged: Boolean(thread.conversation.flaggedAt),
      },
      me: { actorType: thread.actorType, displayName: thread.me.displayName, muted: thread.me.muted },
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
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load this chat"), 500);
  }
}

/** Send a message: either typed, or one of ours. */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { body?: unknown; cannedId?: unknown; attachment?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // `null` and `[]` are valid JSON, so req.json() returns them without throwing
  // and the catch above never runs. Reaching a property on null is a TypeError,
  // which this route does not catch and Next turns into a bare 500.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const limited = enforce(req, "chat", identity.userId, "Slow down — too many messages at once.");
  if (limited) return limited;

  try {
    const thread = await loadThread(id, identity.userId);
    if (!thread) return jsonError("Conversation not found", 404);

    // An attachment path with no scanner is worse than no attachment path. The
    // refusal is explicit so a client is not left guessing why nothing happened.
    if (body.attachment !== undefined && !chatAttachmentsEnabled()) {
      return jsonError(
        "Attachments are turned off. Describe the problem in words, or open a support case with a photo.",
        415,
      );
    }

    // The booking must still put these two in contact — a released driver, an
    // unpaid order or a removed merchant all land here.
    const eligible = conversationEligibility(thread.booking, thread.conversation.kind);
    if (!eligible.ok) return jsonError(eligible.reason, eligible.status);

    const posting = postingState(thread.conversation);
    if (!posting.ok) return jsonError(posting.reason, posting.status);

    if (thread.me.blockedAt) {
      return jsonError("You blocked this chat. Open a support case if you need help.", 409);
    }
    if (thread.counterpart?.blockedAt) {
      return jsonError("This chat is closed. Open a support case if you need help.", 409);
    }

    let text: string;
    let kind: MessageKind;
    let redacted = false;

    if (typeof body.cannedId === "string" && body.cannedId) {
      const canned = cannedFor(thread.actorType, body.cannedId);
      // Allow-listed per actor: a customer cannot send "your order is ready".
      if (!canned) return jsonError("Unknown quick message", 400);
      text = canned.body;
      kind = "CANNED";
    } else {
      const typed = typeof body.body === "string" ? body.body.trim() : "";
      if (typed.length < 1) return jsonError("Write a message first", 400);
      if (typed.length > chatConfig().messageMaxLength) {
        return jsonError(`Keep it under ${chatConfig().messageMaxLength} characters`, 400);
      }
      const clean = redactContactDetails(typed);
      text = clean.body;
      redacted = clean.redacted;
      kind = "TEXT";
    }

    const message = await appendMessage({
      conversationId: id,
      senderId: identity.userId,
      senderType: thread.actorType,
      kind,
      body: text,
      redacted,
    });

    if (redacted) {
      // Worth an operator's attention as a pattern, not as a single event.
      await recordBookingEvent({
        bookingId: thread.conversation.bookingId,
        event: "CHAT_REDACTED",
        actorType: thread.actorType,
        actorId: identity.userId,
        metadata: { kind: thread.conversation.kind, messageId: message.id },
      });
    }

    // Generic on purpose: the body of a message must not appear on a lock screen
    // that anyone standing nearby can read.
    if (thread.counterpart && !thread.counterpart.blockedAt) {
      const muted = await prisma.conversationParticipant.findFirst({
        where: { conversationId: id, userId: thread.counterpart.userId },
        select: { muted: true },
      });
      if (!muted?.muted) {
        await createNotification({
          userId: thread.counterpart.userId,
          title: "New message",
          body: `${thread.me.displayName} sent a message about your NOWWW order.`,
          type: "CHAT_MESSAGE",
          data: { conversationId: id, bookingId: thread.conversation.bookingId, href: `/chat/${id}` },
        });
      }
    }

    return jsonCreated({
      message: projectMessage(message, identity.userId, thread.counterpart?.lastReadAt ?? null),
      // Said plainly, and only to the person who typed it.
      ...(redacted
        ? { notice: "Contact details were removed from your message. Keep this order on NOWWW so support can see it." }
        : {}),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not send that message"), 500);
  }
}

/** Read receipts, typing, mute and block. */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { action?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // `null` and `[]` are valid JSON, so req.json() returns them without throwing
  // and the catch above never runs. Reaching a property on null is a TypeError,
  // which this route does not catch and Next turns into a bare 500.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const action = String(body.action || "").toLowerCase();
  const limited = enforce(req, action === "block" ? "chat" : "chatPresence", identity.userId);
  if (limited) return limited;

  try {
    const thread = await loadThread(id, identity.userId);
    if (!thread) return jsonError("Conversation not found", 404);

    const now = new Date();

    switch (action) {
      case "read":
        await prisma.conversationParticipant.update({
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
        await prisma.conversationParticipant.update({
          where: { id: thread.me.id },
          data: { typingUntil, lastSeenAt: now },
        });
        return jsonOk({ ok: true });
      }

      case "mute":
      case "unmute":
        await prisma.conversationParticipant.update({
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
        await prisma.conversationParticipant.update({
          where: { id: thread.me.id },
          data: { blockedAt: now, muted: true },
        });
        await prisma.conversation.update({
          where: { id },
          data: { status: "CLOSED", closedAt: now, closedReason: "blocked by participant", flaggedAt: thread.conversation.flaggedAt ?? now },
        });
        await recordBookingEvent({
          bookingId: thread.conversation.bookingId,
          event: "CHAT_BLOCKED",
          actorType: thread.actorType,
          actorId: identity.userId,
          metadata: { kind: thread.conversation.kind },
        });
        return jsonOk({
          ok: true,
          blocked: true,
          notice: "This chat is closed and an operator has been told. Open a support case if you need help with the order.",
        });
      }

      default:
        return jsonError("action must be read, typing, mute, unmute or block", 400);
    }
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not update this chat"), 500);
  }
}
