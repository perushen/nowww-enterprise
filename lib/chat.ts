import { prisma } from "@/lib/prisma";
import { chatAttachmentsEnabled, chatConfig } from "@/lib/pilot-config";
import { createHash } from "node:crypto";
import { createNotification, scheduleNotificationDelivery } from "@/lib/notifications";
import { recordBookingEvent } from "@/lib/booking-events";
import type { ActorType, ConversationKind, MessageKind, Prisma } from "@prisma/client";

/**
 * Role-scoped conversations.
 *
 * A delivery that cannot be talked about fails at the door. "I'm at the back
 * gate", "I can't find the buzzer", "we're out of the 2l, is 1l fine" — none of
 * that was expressible, so the only channel between two people in the middle of
 * an order was a support case an operator had to read.
 *
 * Three decisions shape everything here.
 *
 * 1. **A thread is derived, never requested.** It exists because a booking put
 *    these two people in contact, and there is exactly one per pair per booking.
 * 2. **Authority is re-derived on every request.** The participant row holds read
 *    state and a display name; it is never the reason someone is allowed in. A
 *    driver released from a job loses the thread on their next request even
 *    though their row still exists.
 * 3. **Contact details are removed on the way in.** A phone number that was never
 *    stored cannot leak later through a projection nobody reviewed.
 */

/** What a conversation is for, and who is in it. */
export const CONVERSATION_KINDS = ["CUSTOMER_DRIVER", "CUSTOMER_MERCHANT"] as const;

export type ChatBooking = {
  id: string;
  userId: string;
  status: string;
  paymentStatus: string;
  type: string;
  fulfillment: string;
  vendorId: string | null;
  driverId: string | null;
  vendor?: { userId: string; businessName: string } | null;
  driver?: { userId: string; user?: { name: string } | null } | null;
  user?: { name: string } | null;
};

const TERMINAL = new Set(["COMPLETED", "CANCELLED"]);

/**
 * Canned messages.
 *
 * A driver reading a keyboard at a traffic light is a safety problem, so the
 * things people actually need to say are one tap. These are ours, so they are
 * never redacted and never mistyped, and none of them promises anything the
 * platform cannot do.
 */
export const CANNED_MESSAGES: Record<ActorType, { id: string; body: string }[]> = {
  CUSTOMER: [
    { id: "coming-down", body: "I'm coming down now." },
    { id: "at-gate", body: "Please come to the gate — I'll meet you there." },
    { id: "leave-at-door", body: "Please leave it at the door, thank you." },
    { id: "two-minutes", body: "Two minutes, sorry — almost there." },
    { id: "cant-find-you", body: "I can't see you. Where are you standing?" },
    { id: "thanks", body: "Thank you!" },
  ],
  DRIVER: [
    { id: "on-my-way", body: "On my way to you." },
    { id: "five-minutes", body: "About five minutes away." },
    { id: "outside", body: "I'm outside." },
    { id: "cant-find-address", body: "I can't find the address. Can you describe the entrance?" },
    { id: "gate-closed", body: "The gate is closed. How do I get in?" },
    { id: "traffic", body: "Heavy traffic, running a little late. Still coming." },
  ],
  MERCHANT: [
    { id: "preparing", body: "We're preparing your order now." },
    { id: "ready-soon", body: "Your order will be ready in about ten minutes." },
    { id: "item-out", body: "One item is out of stock. Would a substitute be alright?" },
    { id: "ready", body: "Your order is ready and waiting." },
  ],
  // The platform writes its own text; an operator replies through a support
  // case, which is the channel that is already audited and already has a
  // reference the customer can quote.
  OPERATOR: [],
  SYSTEM: [],
  PROVIDER: [],
};

export function cannedFor(actorType: ActorType, id: string) {
  return CANNED_MESSAGES[actorType]?.find((c) => c.id === id) ?? null;
}

/**
 * Remove contact details and links from what someone typed.
 *
 * Two different risks, one answer. Moving a customer off-platform onto a private
 * number strips away the audit trail, the support route and the block — and it is
 * the standard opening move of every delivery scam. A link is the cheapest
 * phishing vector there is, and no honest driver needs to send one.
 *
 * Anything with nine or more digits in it goes: South African mobile numbers,
 * international numbers, and ID numbers, which nobody should be typing here
 * either. Shorter runs are left alone, so a street number, a price, a time and
 * an order quantity all survive.
 *
 * Spoken-out digits ("zero eight two...") are not caught. That is a known limit,
 * not an oversight: catching them means guessing at language, and a redactor that
 * mangles ordinary sentences gets talked around rather than obeyed.
 */
// Greedy on purpose: a lazy quantifier stops at six characters and then counts
// eight digits, so "0821112222" would slip through the nine-digit threshold.
const DIGIT_RUN = /\(?\+?\d[\d\s().+-]{6,}\d/g;
const EMAIL = /[^\s@]+@[^\s@]{2,}\.[a-z]{2,}/gi;
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:co\.za|com|net|org|io|me|link|xyz)\b(?:\/\S*)?/gi;

export function redactContactDetails(input: string): { body: string; redacted: boolean } {
  let redacted = false;

  let body = input.replace(EMAIL, () => {
    redacted = true;
    return "[contact details removed]";
  });

  body = body.replace(LINK, () => {
    redacted = true;
    return "[link removed]";
  });

  body = body.replace(DIGIT_RUN, (match) => {
    const digits = match.replace(/\D/g, "").length;
    if (digits < 9) return match;
    redacted = true;
    return "[contact details removed]";
  });

  return { body, redacted };
}

/** Explains itself, because every refusal here is shown to a person. */
 type Eligibility = { ok: true } | { ok: false; reason: string; status: number };

/**
 * Whether this booking puts these two people in contact yet.
 *
 * Payment first in both cases. An unpaid order is a browsing session, and a
 * merchant or a driver being messaged about one is being messaged by a stranger.
 */
export function conversationEligibility(booking: ChatBooking, kind: ConversationKind): Eligibility {
  if (booking.paymentStatus !== "PAID") {
    return { ok: false, reason: "Chat opens once the order is paid.", status: 409 };
  }

  if (kind === "CUSTOMER_MERCHANT") {
    if (!booking.vendorId || !booking.vendor) {
      return { ok: false, reason: "This order has no merchant to chat to.", status: 409 };
    }
    return { ok: true };
  }

  if (!booking.driverId || !booking.driver) {
    return { ok: false, reason: "Chat opens once a General is assigned.", status: 409 };
  }
  return { ok: true };
}

/** The pair, as the platform currently understands the booking. */
 function participantsFor(booking: ChatBooking, kind: ConversationKind) {
  const customer = {
    userId: booking.userId,
    actorType: "CUSTOMER" as ActorType,
    displayName: firstName(booking.user?.name) || "Customer",
  };

  if (kind === "CUSTOMER_MERCHANT") {
    if (!booking.vendor) return null;
    return [
      customer,
      {
        userId: booking.vendor.userId,
        actorType: "MERCHANT" as ActorType,
        // A trading name is published, so it is not a disclosure.
        displayName: booking.vendor.businessName || "Merchant",
      },
    ];
  }

  if (!booking.driver) return null;
  return [
    customer,
    {
      userId: booking.driver.userId,
      actorType: "DRIVER" as ActorType,
      displayName: firstName(booking.driver.user?.name) || "General",
    },
  ];
}

/**
 * First name only.
 *
 * Someone arriving at a stranger's door does not need that stranger's surname,
 * and the stranger does not need theirs.
 */
 function firstName(name?: string | null) {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Which hat this person wears on this booking, or null if they are not part of it.
 *
 * Derived from the booking every time. This is the whole authorization model for
 * chat, and it deliberately does not consult the participant table.
 */
export function actorOnBooking(
  booking: ChatBooking,
  userId: string,
  kind: ConversationKind,
): ActorType | null {
  if (booking.userId === userId) return "CUSTOMER";
  if (kind === "CUSTOMER_MERCHANT" && booking.vendor?.userId === userId) return "MERCHANT";
  if (kind === "CUSTOMER_DRIVER" && booking.driver?.userId === userId) return "DRIVER";
  return null;
}

/**
 * When a finished booking's thread stops accepting messages.
 *
 * Not immediately. "You left it at the wrong door" arrives after the driver has
 * marked the job complete, and a thread that slams shut on completion sends that
 * conversation into a support queue for no reason.
 */
 function closureTimeFor(now = new Date()) {
  return new Date(now.getTime() + chatConfig().supportWindowMinutes * 60_000);
}

export function isTerminalBooking(status: string) {
  return TERMINAL.has(status);
}

/** Whether new messages are still accepted, and what to tell someone if not. */
export function postingState(
  conversation: { status: string; closesAt: Date | null },
  now = new Date(),
): Eligibility {
  if (conversation.status === "CLOSED") {
    return {
      ok: false,
      reason: "This chat is closed. Open a support case if you still need help.",
      status: 409,
    };
  }
  if (conversation.closesAt && conversation.closesAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      reason: "This chat closed when the order finished. Open a support case if you still need help.",
      status: 409,
    };
  }
  return { ok: true };
}

/**
 * Presence, in buckets.
 *
 * "Active now" and "recently active" are useful; a timestamp is surveillance. The
 * exact time the other side last opened the app never leaves the server.
 */
export function presenceBucket(lastSeenAt: Date | null, now = Date.now()): "now" | "recent" | "away" {
  if (!lastSeenAt) return "away";
  const age = now - lastSeenAt.getTime();
  if (age <= chatConfig().presenceSeconds * 1000) return "now";
  if (age <= 15 * 60_000) return "recent";
  return "away";
}

export function isTyping(typingUntil: Date | null, now = Date.now()) {
  return Boolean(typingUntil && typingUntil.getTime() > now);
}

/**
 * Open the thread, or return the one that already exists.
 *
 * Idempotent by the unique pair on (bookingId, kind), so two devices racing get
 * the same thread rather than two. Participants are refreshed on every call: a
 * reassigned driver replaces the old one, and the person who left is marked as
 * having left rather than deleted, because they wrote some of the history.
 */
export async function ensureConversation(booking: ChatBooking, kind: ConversationKind) {
  return prisma.$transaction(async db => {
    // Callers may have loaded this booking before a driver was replaced. Never
    // let that stale snapshot restore a departed participant's private window.
    await db.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${booking.id} FOR UPDATE`;
    const current = await db.booking.findUnique({
      where: { id: booking.id },
      include: {
        user: { select: { name: true } },
        vendor: { select: { userId: true, businessName: true } },
        driver: { select: { userId: true, user: { select: { name: true } } } },
      },
    });
    if (!current) return null;
    const pair = participantsFor(current, kind);
    if (!pair) return null;
    const existing = await db.conversation.findUnique({
      where: { bookingId_kind: { bookingId: booking.id, kind } },
      include: { participants: true },
    });
    if (existing) {
      await db.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${existing.id} FOR UPDATE`;
      await syncParticipants(existing.id, existing.participants, pair, existing.lastMessageAt, db);
      return existing;
    }
    // The booking lock serializes all openers for this booking, including two
    // first requests, so a uniqueness violation cannot poison the transaction.
    return db.conversation.create({
      data: { bookingId: booking.id, kind, participants: { create: pair } },
      include: { participants: true },
    });
  });
}

type PairMember = { userId: string; actorType: ActorType; displayName: string };

/**
 * The instant a late joiner's history starts.
 *
 * `joinedAt` is compared with `>=`, so a message written in the *same
 * millisecond* as the join would be visible to someone who was not there for it.
 * A millisecond is narrow, and "narrow" is not a privacy guarantee: the floor is
 * therefore placed strictly after the last message the thread already has, so
 * every existing message is unambiguously before it.
 *
 * Doing it on the write rather than the read keeps `>=` correct for the ordinary
 * case too — the customer joins as the thread is created and must still see the
 * opening message posted in that same millisecond.
 */
export function joinFloor(lastMessageAt: Date | null, now = new Date()) {
  if (!lastMessageAt) return now;
  return new Date(Math.max(now.getTime(), lastMessageAt.getTime() + 1));
}

async function syncParticipants(
  conversationId: string,
  current: { id: string; userId: string; leftAt: Date | null }[],
  pair: PairMember[],
  lastMessageAt: Date | null = null,
  db: Prisma.TransactionClient = prisma,
) {
  const wanted = new Set(pair.map((p) => p.userId));

  for (const member of pair) {
    const row = current.find((c) => c.userId === member.userId);
    if (!row) {
      await db.conversationParticipant.create({
        data: { conversationId, ...member, joinedAt: joinFloor(lastMessageAt) },
      });
    } else if (row.leftAt) {
      // A returning General starts a new private window. Their original floor
      // would expose what the customer said while another General held the job.
      await db.conversationParticipant.update({
        where: { id: row.id },
        data: {
          leftAt: null, joinedAt: joinFloor(lastMessageAt),
          lastReadAt: null, lastSeenAt: null, typingUntil: null,
        },
      });
    }
  }

  for (const row of current) {
    if (!wanted.has(row.userId) && !row.leftAt) {
      await db.conversationParticipant.update({
        where: { id: row.id },
        data: { leftAt: new Date() },
      });
    }
  }
}

/** Write a message the platform authored. Never redacted; it is our own text. */
export async function postSystemMessage(conversationId: string, body: string, db: Prisma.TransactionClient = prisma) {
  const created = await db.message.create({
    data: { conversationId, senderType: "SYSTEM", kind: "SYSTEM", body },
  });
  await db.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: created.createdAt },
  });
  return created;
}

/**
 * Close a thread because the booking ended, leaving the support window open.
 *
 * Idempotent: a second call on an already-scheduled closure changes nothing, so
 * the sweep and the lifecycle handler can both call it.
 */
export async function scheduleClosure(bookingId: string, reason: string, now = new Date()) {
  const open = await prisma.conversation.findMany({
    where: { bookingId, status: "OPEN", closesAt: null },
    select: { id: true },
  });
  if (!open.length) return 0;

  const closesAt = closureTimeFor(now);
  const minutes = chatConfig().supportWindowMinutes;
  for (const row of open) {
    await prisma.conversation.update({
      where: { id: row.id },
      data: { closesAt, closedReason: reason },
    });
    await postSystemMessage(
      row.id,
      `This chat stays open for another ${minutes} minutes, then closes. After that, use support.`,
    );
  }
  return open.length;
}

/** What the API returns for one message. Nothing here identifies a person. */
export function projectMessage(
  message: {
    id: string;
    senderId: string | null;
    senderType: ActorType;
    kind: MessageKind;
    body: string;
    redacted: boolean;
    createdAt: Date;
  },
  viewerId: string,
  counterpartReadAt: Date | null,
) {
  return {
    id: message.id,
    mine: message.senderId === viewerId,
    senderType: message.senderType,
    kind: message.kind,
    body: message.body,
    // The sender is told their message was edited; the recipient is not told
    // what was taken out of it.
    redacted: message.senderId === viewerId ? message.redacted : false,
    createdAt: message.createdAt,
    readByThem:
      message.senderId === viewerId
        ? Boolean(counterpartReadAt && counterpartReadAt.getTime() >= message.createdAt.getTime())
        : undefined,
  };
}

 type MessageInput = {
  id?: string;
  conversationId: string;
  senderId: string;
  senderType: ActorType;
  kind: MessageKind;
  body: string;
  redacted: boolean;
};

/** Persist a message and move the thread's ordering key with it. */
export async function appendMessage(input: MessageInput, db: Prisma.TransactionClient = prisma) {
  const created = await db.message.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      conversationId: input.conversationId,
      senderId: input.senderId,
      senderType: input.senderType,
      kind: input.kind,
      body: input.body,
      redacted: input.redacted,
    },
  });
  await db.conversation.updateMany({
    where: { id: input.conversationId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: created.createdAt } }] },
    data: { lastMessageAt: created.createdAt },
  });
  return created;
}

export class ChatSendError extends Error {
  constructor(message: string, public status: number) { super(message); this.name = "ChatSendError"; }
}

export type ChatSendInput = { body?: unknown; cannedId?: unknown; attachment?: unknown; clientMessageId?: unknown };

/** Existing primary-key uniqueness provides retry safety without a migration. */
export function chatMessageId(conversationId: string, senderId: string, clientMessageId: string) {
  return `chat_${createHash("sha256").update(JSON.stringify([conversationId, senderId, clientMessageId])).digest("hex")}`;
}

/**
 * A send commits its message, audit and inbox/outbox together. The booking lock
 * serializes authorization with reassignment; conversation/participant locks
 * serialize closing and blocking before the current relationship is read.
 */
export async function sendChatMessage(conversationId: string, senderId: string, input: ChatSendInput) {
  if (input.clientMessageId !== undefined &&
    (typeof input.clientMessageId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.clientMessageId))) {
    throw new ChatSendError("Invalid message retry key", 400);
  }
  const result = await prisma.$transaction(async tx => {
    const reference = await tx.conversation.findUnique({ where: { id: conversationId }, select: { bookingId: true } });
    if (!reference) throw new ChatSendError("Conversation not found", 404);
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${reference.bookingId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${conversationId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "ConversationParticipant" WHERE "conversationId" = ${conversationId} ORDER BY "id" FOR UPDATE`;
    const conversation = await tx.conversation.findUnique({
      where: { id: conversationId },
      include: {
        participants: true,
        booking: { include: {
          user: { select: { name: true } }, vendor: { select: { userId: true, businessName: true } },
          driver: { select: { userId: true, user: { select: { name: true } } } },
        } },
      },
    });
    if (!conversation) throw new ChatSendError("Conversation not found", 404);
    const actorType = actorOnBooking(conversation.booking, senderId, conversation.kind);
    const mine = conversation.participants.find(p => p.userId === senderId && !p.leftAt);
    if (!actorType || !mine) throw new ChatSendError("Conversation not found", 404);
    const counterpart = conversation.participants.find(p => p.userId !== senderId && !p.leftAt && actorOnBooking(conversation.booking, p.userId, conversation.kind));
    if (input.attachment !== undefined && !chatAttachmentsEnabled()) {
      throw new ChatSendError("Attachments are turned off. Describe the problem in words, or open a support case with a photo.", 415);
    }
    let body: string;
    let kind: MessageKind;
    let redacted = false;
    if (typeof input.cannedId === "string" && input.cannedId) {
      const canned = cannedFor(actorType, input.cannedId);
      if (!canned) throw new ChatSendError("Unknown quick message", 400);
      body = canned.body; kind = "CANNED";
    } else {
      const typed = typeof input.body === "string" ? input.body.trim() : "";
      if (!typed) throw new ChatSendError("Write a message first", 400);
      if (typed.length > chatConfig().messageMaxLength) throw new ChatSendError(`Keep it under ${chatConfig().messageMaxLength} characters`, 400);
      const clean = redactContactDetails(typed);
      body = clean.body; redacted = clean.redacted; kind = "TEXT";
    }
    const id = typeof input.clientMessageId === "string" ? chatMessageId(conversationId, senderId, input.clientMessageId.toLowerCase()) : undefined;
    const existing = id ? await tx.message.findUnique({ where: { id } }) : null;
    if (existing) {
      // A returning participant must not lift their new history floor through
      // the retry endpoint, even when they remember an old client key.
      if (existing.createdAt < mine.joinedAt) throw new ChatSendError("Message no longer available", 404);
      if (existing.body !== body || existing.kind !== kind || existing.redacted !== redacted) {
        throw new ChatSendError("This retry key belongs to a different message", 409);
      }
      return { message: projectMessage(existing, senderId, counterpart?.lastReadAt ?? null), redacted: existing.redacted, replayed: true };
    }
    const eligible = conversationEligibility(conversation.booking, conversation.kind);
    if (!eligible.ok) throw new ChatSendError(eligible.reason, eligible.status);
    const posting = postingState(conversation);
    if (!posting.ok) throw new ChatSendError(posting.reason, posting.status);
    if (mine.blockedAt || counterpart?.blockedAt) throw new ChatSendError("This chat is closed. Open a support case if you need help.", 409);
    const message = await appendMessage({ id, conversationId, senderId, senderType: actorType, kind, body, redacted }, tx);
    if (redacted) await recordBookingEvent({
      bookingId: conversation.bookingId, event: "CHAT_REDACTED", actorType, actorId: senderId,
      metadata: { kind: conversation.kind, messageId: message.id },
    }, tx);
    if (counterpart && !counterpart.muted && !counterpart.blockedAt) await createNotification({
      userId: counterpart.userId, title: "New message", body: `${mine.displayName} sent a message about your NOWWW order.`,
      type: "CHAT_MESSAGE", idempotencyKey: `CHAT_MESSAGE:${message.id}`,
      data: { conversationId, bookingId: conversation.bookingId, href: `/chat/${conversationId}` },
    }, tx);
    return { message: projectMessage(message, senderId, counterpart?.lastReadAt ?? null), redacted, replayed: false };
  });
  if (!result.replayed) scheduleNotificationDelivery();
  return result;
}

