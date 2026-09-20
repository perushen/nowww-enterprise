import { createNotification } from "@/lib/notifications";
import { chatConfig } from "@/lib/pilot-config";
import { prisma } from "@/lib/prisma";
import { chatAccess, channelsFor, counterpartFor, type ChatActor, type ChatBooking, type ChatChannel } from "@/lib/chat/policy";
import { prepareMessage } from "@/lib/chat/redact";

/**
 * The database side of chat.
 *
 * Every function here re-reads the booking and asks lib/chat/policy for a
 * verdict before it touches a conversation. Nothing trusts a conversation id
 * that arrived in a request: knowing an id is not a relationship.
 */

/** Exactly the booking fields the rules need, and nothing else. */
const BOOKING_FIELDS = {
  id: true, userId: true, status: true, paymentStatus: true,
  vendorId: true, merchantStatus: true, lifecycleUpdatedAt: true,
  driver: { select: { userId: true } },
  vendor: { select: { userId: true, approvalStatus: true, proposalOnly: true } },
} as const;

export async function loadChatBooking(bookingId: string): Promise<ChatBooking | null> {
  if (!bookingId) return null;
  return prisma.booking.findUnique({ where: { id: bookingId }, select: BOOKING_FIELDS });
}

/** What the other person is called, to the person reading. Names only. */
async function displayNames(ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((user) => [user.id, user.name]));
}

export type ChannelSummary = {
  channel: ChatChannel;
  conversationId: string | null;
  /** Whoever is at the other end from the person reading this. */
  counterpartName: string;
  /** What they are to the reader, in words: "Your General", "The customer". */
  counterpartLabel: string;
  /** A word for a tab, when someone has more than one conversation open. */
  tabLabel: string;
  status: "OPEN" | "CLOSED";
  canSend: boolean;
  reason: string | null;
  unread: number;
  lastMessageAt: Date | null;
};

/** Every channel on this booking that this actor may see, with its state. */
export async function channelSummaries(booking: ChatBooking, actor: ChatActor, now = new Date()) {
  const visible = channelsFor(booking)
    .map((channel) => ({ channel, verdict: chatAccess(booking, channel, actor, now) }))
    .filter((entry) => entry.verdict.read);
  if (!visible.length) return [];

  const conversations = await prisma.conversation.findMany({
    where: { bookingId: booking.id, channel: { in: visible.map((entry) => entry.channel) } },
    select: { id: true, channel: true, status: true, counterpartId: true, lastMessageAt: true },
  });

  const names = await displayNames([
    booking.userId,
    ...visible.map((entry) => counterpartFor(booking, entry.channel) ?? ""),
  ]);

  // Everyone is somebody else's counterpart. A General opening this sees the
  // customer's name, not their own, so the header is written from whoever is
  // holding the phone.
  const readerIsCustomer = actor.userId === booking.userId;

  const summaries: ChannelSummary[] = [];
  for (const { channel, verdict } of visible) {
    const counterpartId = counterpartFor(booking, channel)!;
    const conversation = conversations.find(
      (row) => row.channel === channel && row.counterpartId === counterpartId,
    );
    const fallback = channel === "CUSTOMER_DRIVER" ? "General" : "Store";
    const otherName = readerIsCustomer
      ? names.get(counterpartId) ?? fallback
      : names.get(booking.userId) ?? "Customer";
    // An operator is neither side, and is reading to settle something between
    // the two, so they are shown both names rather than a point of view.
    const operatorView = !readerIsCustomer && actor.userId !== counterpartId;
    summaries.push({
      channel,
      conversationId: conversation?.id ?? null,
      counterpartName: operatorView
        ? `${names.get(booking.userId) ?? "Customer"} and ${names.get(counterpartId) ?? fallback}`
        : otherName,
      counterpartLabel: operatorView
        ? (channel === "CUSTOMER_DRIVER" ? "Customer and General" : "Customer and store")
        : readerIsCustomer
          ? (channel === "CUSTOMER_DRIVER" ? "Your General" : "The store")
          : "The customer",
      tabLabel: readerIsCustomer ? fallback : "Customer",
      status: conversation?.status ?? "OPEN",
      canSend: verdict.send,
      reason: verdict.reason,
      unread: conversation
        ? await prisma.chatMessage.count({
            where: { conversationId: conversation.id, authorId: { not: actor.userId }, readAt: null },
          })
        : 0,
      lastMessageAt: conversation?.lastMessageAt ?? null,
    });
  }
  return summaries;
}

export type ChatMessageView = {
  id: string;
  authorType: string;
  mine: boolean;
  body: string;
  redacted: boolean;
  createdAt: Date;
  readAt: Date | null;
};

function view(message: {
  id: string; authorId: string; authorType: string; body: string;
  redacted: boolean; createdAt: Date; readAt: Date | null;
}, actor: ChatActor): ChatMessageView {
  return {
    id: message.id,
    authorType: message.authorType,
    // Who said it, without handing over the account that said it.
    mine: message.authorId === actor.userId,
    body: message.body,
    redacted: message.redacted,
    createdAt: message.createdAt,
    readAt: message.readAt,
  };
}

/**
 * One page of history, newest last.
 *
 * `before` pages backwards through a long conversation. Reading also marks the
 * other side's messages delivered, which is what lets the sender's app say a
 * message arrived without either side polling a second endpoint.
 */
export async function history(conversationId: string, actor: ChatActor, before?: Date) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, bookingId: true, channel: true, counterpartId: true, status: true },
  });
  if (!conversation) return null;

  const booking = await loadChatBooking(conversation.bookingId);
  if (!booking) return null;
  // The conversation's own counterpart must still be the booking's, or this is
  // a conversation from before a reassignment and belongs to nobody now.
  if (counterpartFor(booking, conversation.channel as ChatChannel) !== conversation.counterpartId) {
    return null;
  }
  const verdict = chatAccess(booking, conversation.channel as ChatChannel, actor);
  if (!verdict.read) return null;

  const config = chatConfig();
  const rows = await prisma.chatMessage.findMany({
    where: { conversationId, ...(before ? { createdAt: { lt: before } } : {}) },
    // Two messages can share a millisecond, and a timestamp alone leaves their
    // order up to the database. The id breaks the tie so a conversation reads
    // the same way twice. The cursor is still the timestamp, so a page boundary
    // falling inside such a pair is the one case this does not cover; at fifty
    // messages a page and human typing speed it is not worth a compound cursor.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: config.pageSize,
    select: {
      id: true, authorId: true, authorType: true, body: true,
      redacted: true, createdAt: true, readAt: true,
    },
  });

  await prisma.chatMessage.updateMany({
    where: { conversationId, authorId: { not: actor.userId }, deliveredAt: null },
    data: { deliveredAt: new Date() },
  });

  return {
    conversationId,
    bookingId: booking.id,
    channel: conversation.channel,
    status: conversation.status,
    canSend: verdict.send,
    reason: verdict.reason,
    messages: rows.reverse().map((row) => view(row, actor)),
    hasMore: rows.length === config.pageSize,
  };
}

/** Mark what the other side said as read. Never marks your own. */
export async function markRead(conversationId: string, actor: ChatActor) {
  const read = await history(conversationId, actor);
  if (!read) return null;
  const result = await prisma.chatMessage.updateMany({
    where: { conversationId, authorId: { not: actor.userId }, readAt: null },
    data: { readAt: new Date(), deliveredAt: new Date() },
  });
  return { read: result.count };
}

export type SendOutcome =
  | { ok: true; conversationId: string; message: ChatMessageView }
  | { ok: false; status: number; error: string };

/**
 * Add a message to the conversation for this booking and channel.
 *
 * The conversation is created on first use rather than when a job is accepted,
 * so a delivery nobody needed to discuss leaves no conversation behind. The
 * upsert is on the unique relationship key, so two messages sent at once cannot
 * create two conversations.
 */
export async function sendMessage(opts: {
  booking: ChatBooking;
  channel: ChatChannel;
  actor: ChatActor;
  body: unknown;
  now?: Date;
}): Promise<SendOutcome> {
  const now = opts.now ?? new Date();
  const verdict = chatAccess(opts.booking, opts.channel, opts.actor, now);
  // Read is the gate for existence. Someone who cannot read this conversation
  // is told the same thing as someone whose booking id was a guess.
  if (!verdict.read || !verdict.participants) return { ok: false, status: 404, error: "Conversation not found" };
  if (!verdict.send) return { ok: false, status: 409, error: verdict.reason ?? "This conversation is closed." };

  const config = chatConfig();
  const prepared = prepareMessage(opts.body, config.messageMaxLength);
  if (!prepared) {
    return { ok: false, status: 400, error: `Write a message of up to ${config.messageMaxLength} characters.` };
  }

  const authorType = opts.actor.userId === opts.booking.userId
    ? "CUSTOMER"
    : opts.channel === "CUSTOMER_DRIVER" ? "DRIVER" : "MERCHANT";
  const recipientId = opts.actor.userId === verdict.participants.customerId
    ? verdict.participants.counterpartId
    : verdict.participants.customerId;

  const { conversationId, message, firstUnread } = await prisma.$transaction(async (tx) => {
    const conversation = await tx.conversation.upsert({
      where: {
        bookingId_channel_counterpartId: {
          bookingId: opts.booking.id,
          channel: opts.channel,
          counterpartId: verdict.participants!.counterpartId,
        },
      },
      create: {
        bookingId: opts.booking.id,
        channel: opts.channel,
        customerId: verdict.participants!.customerId,
        counterpartId: verdict.participants!.counterpartId,
        lastMessageAt: now,
      },
      update: { lastMessageAt: now, status: "OPEN", closedAt: null, closeReason: null },
      select: { id: true },
    });

    // Whether the recipient already has something waiting decides if they are
    // told again. Counted inside the transaction so two quick messages cannot
    // both look like the first.
    const waiting = await tx.chatMessage.count({
      where: { conversationId: conversation.id, authorId: opts.actor.userId, readAt: null },
    });

    const created = await tx.chatMessage.create({
      data: {
        conversationId: conversation.id,
        authorId: opts.actor.userId,
        authorType,
        body: prepared.body,
        redacted: prepared.redacted,
        createdAt: now,
      },
      select: {
        id: true, authorId: true, authorType: true, body: true,
        redacted: true, createdAt: true, readAt: true,
      },
    });

    return { conversationId: conversation.id, message: created, firstUnread: waiting === 0 };
  });

  // One notification per unread run, not one per message: a quick exchange
  // should not buzz a phone six times. The text is deliberately generic — a
  // wake-up push can reach a lock screen, and what two people say to each
  // other about an address is not lock-screen material.
  if (firstUnread) {
    await createNotification({
      userId: recipientId,
      title: "New message",
      body: "Open nowww to read it.",
      type: "CHAT_MESSAGE",
      data: {
        bookingId: opts.booking.id,
        conversationId,
        href: recipientId === verdict.participants.customerId
          ? `/track/${opts.booking.id}`
          : opts.channel === "CUSTOMER_DRIVER" ? "/driver" : "/merchant",
        audience: recipientId === verdict.participants.customerId
          ? "CUSTOMER"
          : opts.channel === "CUSTOMER_DRIVER" ? "GENERAL" : "MERCHANT",
      },
    });
  }

  return { ok: true, conversationId, message: view(message, opts.actor) };
}
