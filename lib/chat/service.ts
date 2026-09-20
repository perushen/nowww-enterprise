import { createNotification } from "@/lib/notifications";
import { chatConfig } from "@/lib/pilot-config";
import { prisma } from "@/lib/prisma";
import { chatAccess, channelsFor, counterpartFor, type ChatActor, type ChatBooking, type ChatChannel } from "@/lib/chat/policy";
import { prepareMessage } from "@/lib/chat/redact";
import { actorRoleForBooking, openCase } from "@/lib/support";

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
  /** True when this reader has stopped being buzzed by this conversation. */
  muted: boolean;
  /** True when this reader has already reported it and an operator has it. */
  reported: boolean;
};

/** Every channel on this booking that this actor may see, with its state. */
export async function channelSummaries(booking: ChatBooking, actor: ChatActor, now = new Date()) {
  const visible = channelsFor(booking)
    .map((channel) => ({ channel, verdict: chatAccess(booking, channel, actor, now) }))
    .filter((entry) => entry.verdict.read);
  if (!visible.length) return [];

  const conversations = await prisma.conversation.findMany({
    where: { bookingId: booking.id, channel: { in: visible.map((entry) => entry.channel) } },
    select: {
      id: true, channel: true, status: true, counterpartId: true, lastMessageAt: true,
      customerMutedAt: true, counterpartMutedAt: true,
      reports: { select: { reportedById: true } },
    },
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
      muted: Boolean(readerIsCustomer ? conversation?.customerMutedAt : conversation?.counterpartMutedAt),
      reported: Boolean(conversation?.reports.some((row) => row.reportedById === actor.userId)),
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
  const recipientMuted = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      ...(recipientId === verdict.participants.customerId
        ? { customerMutedAt: { not: null } }
        : { counterpartMutedAt: { not: null } }),
    },
    select: { id: true },
  });

  if (firstUnread && !recipientMuted) {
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


/**
 * Stop being buzzed by a conversation, without losing it.
 *
 * Deliberately not a block. The other person may still be holding the order,
 * and cutting the line between them mid-delivery helps nobody — the messages
 * keep arriving in the inbox, they just stop reaching the lock screen. Someone
 * who needs more than that needs an operator, which is what reporting is for.
 */
export async function setMuted(opts: {
  booking: ChatBooking;
  channel: ChatChannel;
  actor: ChatActor;
  muted: boolean;
}) {
  const verdict = chatAccess(opts.booking, opts.channel, opts.actor);
  if (!verdict.read || !verdict.participants) return null;
  const isCustomer = opts.actor.userId === verdict.participants.customerId;
  const isCounterpart = opts.actor.userId === verdict.participants.counterpartId;
  // An operator is reading, not participating: there is nothing to mute.
  if (!isCustomer && !isCounterpart) return null;

  const value = opts.muted ? new Date() : null;
  const result = await prisma.conversation.updateMany({
    where: {
      bookingId: opts.booking.id,
      channel: opts.channel,
      counterpartId: verdict.participants.counterpartId,
    },
    data: isCustomer ? { customerMutedAt: value } : { counterpartMutedAt: value },
  });
  // Nothing to mute yet is not a failure: nobody has said anything.
  return { muted: opts.muted, applied: result.count > 0 };
}

/** How a reported conversation is filed for an operator. */
const REPORT_CATEGORY = {
  // Harassment by someone who knows where you live is a safety matter, and is
  // filed as one rather than queued behind billing questions.
  SAFETY: "SAFETY",
  HARASSMENT: "SAFETY",
  SPAM: "OTHER",
  CONTACT_DETAILS: "OTHER",
  OTHER: "OTHER",
} as const;

export type ChatReportReason = keyof typeof REPORT_CATEGORY;

export const REPORT_REASONS = Object.keys(REPORT_CATEGORY) as ChatReportReason[];

const REPORT_SUBJECT: Record<ChatReportReason, string> = {
  SAFETY: "Safety concern in a booking conversation",
  HARASSMENT: "Harassment in a booking conversation",
  SPAM: "Unwanted messages in a booking conversation",
  CONTACT_DETAILS: "Pushed to move the conversation off nowww",
  OTHER: "Reported a booking conversation",
};

export type ReportOutcome =
  | { ok: true; reference: string; alreadyOpen: boolean }
  | { ok: false; status: number; error: string };

/**
 * Report what was said, and hand an operator the words.
 *
 * The case carries the reported message and the exchange around it as they
 * stood when the report was made. That matters: the conversation itself is
 * deleted at the end of its retention period, and evidence that only exists in
 * a row that gets deleted is not evidence.
 *
 * Reporting also mutes the reporter, because someone who has just reported
 * being harassed should not keep being buzzed while they wait.
 */
export async function reportConversation(opts: {
  booking: ChatBooking;
  channel: ChatChannel;
  actor: ChatActor;
  reason: string;
  messageId?: string;
  detail?: unknown;
}): Promise<ReportOutcome> {
  const verdict = chatAccess(opts.booking, opts.channel, opts.actor);
  if (!verdict.read || !verdict.participants) return { ok: false, status: 404, error: "Conversation not found" };

  const isParticipant = opts.actor.userId === verdict.participants.customerId ||
    opts.actor.userId === verdict.participants.counterpartId;
  // An operator reads a conversation; they do not report it to themselves.
  if (!isParticipant) return { ok: false, status: 403, error: "Only the people in a conversation can report it." };

  const reason = (REPORT_REASONS as string[]).includes(opts.reason)
    ? (opts.reason as ChatReportReason)
    : null;
  if (!reason) return { ok: false, status: 400, error: "Choose a reason for the report." };

  const conversation = await prisma.conversation.findUnique({
    where: {
      bookingId_channel_counterpartId: {
        bookingId: opts.booking.id,
        channel: opts.channel,
        counterpartId: verdict.participants.counterpartId,
      },
    },
    select: { id: true },
  });
  if (!conversation) return { ok: false, status: 404, error: "There is nothing in this conversation to report." };

  // One open case per person per conversation. A second report while an
  // operator is already reading adds noise, not urgency.
  const existing = await prisma.chatReport.findFirst({
    where: {
      conversationId: conversation.id,
      reportedById: opts.actor.userId,
      case: { status: { notIn: ["RESOLVED", "CLOSED"] } },
    },
    select: { case: { select: { reference: true } } },
  });
  if (existing?.case) return { ok: true, reference: existing.case.reference, alreadyOpen: true };

  const recent = await prisma.chatMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 10,
    select: { id: true, authorType: true, body: true, createdAt: true },
  });
  const reported = opts.messageId ? recent.find((row) => row.id === opts.messageId) : undefined;

  const detail = typeof opts.detail === "string" ? opts.detail.trim().slice(0, 1000) : "";
  const transcript = recent.reverse()
    // Roles, not account ids: an operator needs to know who said it, not which
    // row to look up.
    .map((row) => `${row.authorType} (${row.createdAt.toISOString()}): ${row.body}`)
    .join("\n");

  const body = [
    `Reason: ${reason}`,
    detail ? `What they said about it: ${detail}` : null,
    reported ? `Reported message: ${reported.body}` : null,
    "",
    "Conversation at the time of the report:",
    transcript || "(no messages)",
  ].filter((line) => line !== null).join("\n");

  const raisedAs = await actorRoleForBooking(opts.actor.userId, opts.actor.role, opts.booking.id);
  const supportCase = await openCase({
    raisedById: opts.actor.userId,
    raisedAs,
    category: REPORT_CATEGORY[reason],
    subject: REPORT_SUBJECT[reason],
    body,
    bookingId: opts.booking.id,
  });

  await prisma.chatReport.create({
    data: {
      conversationId: conversation.id,
      messageId: reported?.id ?? null,
      reportedById: opts.actor.userId,
      reason,
      supportCaseId: supportCase.id,
    },
  });

  await setMuted({ booking: opts.booking, channel: opts.channel, actor: opts.actor, muted: true });

  return { ok: true, reference: supportCase.reference, alreadyOpen: false };
}
