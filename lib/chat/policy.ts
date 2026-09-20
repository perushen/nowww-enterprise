import { chatConfig } from "@/lib/pilot-config";

/**
 * Who may talk to whom on a booking, and until when.
 *
 * All of it is decided here, as pure functions over a booking, so the answer is
 * the same whether it is reached from a route, a worker or a test — and so that
 * reading the rules does not mean reading four handlers.
 *
 * Two principles run through it:
 *
 * A conversation belongs to a relationship, not to a person. It exists because
 * this customer and this General are meeting over this delivery. When the
 * relationship ends the conversation ends with it, and when a different General
 * takes the job they get their own conversation rather than the previous one.
 *
 * Nobody needs the other's phone number. NOWWW carries the message, so a
 * delivery does not cost either side a permanent way to be contacted.
 */

export type ChatChannel = "CUSTOMER_DRIVER" | "CUSTOMER_MERCHANT";

export type ChatActorRole = "USER" | "VENDOR" | "DRIVER" | "ADMIN";

export type ChatActor = { userId: string; role: ChatActorRole };

/** The minimum a booking has to tell us before any of this can be decided. */
export type ChatBooking = {
  id: string;
  userId: string;
  status: string;
  paymentStatus: string;
  vendorId: string | null;
  merchantStatus: string;
  lifecycleUpdatedAt: Date | null;
  driver: { userId: string } | null;
  vendor: { userId: string; approvalStatus: string; proposalOnly: boolean } | null;
};

/** A booking in one of these states is finished; only the support window is left. */
const TERMINAL = new Set(["COMPLETED", "CANCELLED"]);

/** The General is on the job from acceptance until the booking ends. */
const DRIVER_ACTIVE = new Set(["ASSIGNED", "IN_PROGRESS", "ARRIVED"]);

/** A merchant with nothing to do yet has nothing to talk about yet. */
const MERCHANT_ENGAGED = new Set(["PENDING", "PREPARING", "READY", "COLLECTED", "COMPLETED"]);

export type ChatVerdict = {
  /** May this actor see the conversation and its history at all. */
  read: boolean;
  /** May this actor add to it now. */
  send: boolean;
  /**
   * Why sending is unavailable, in words that can be shown to the person.
   * Null when they may send.
   */
  reason: string | null;
  /** The two accounts on either side, when the conversation exists. */
  participants: { customerId: string; counterpartId: string } | null;
};

const DENIED: ChatVerdict = { read: false, send: false, reason: null, participants: null };

/** The counterpart account for a channel, or null when that channel has none yet. */
export function counterpartFor(booking: ChatBooking, channel: ChatChannel): string | null {
  if (channel === "CUSTOMER_DRIVER") return booking.driver?.userId ?? null;
  // A proposal merchant is listed so its business can see its own storefront.
  // It never agreed to supply anything and no money reaches it, so there is
  // nobody on the other end to answer.
  if (!booking.vendor || booking.vendor.proposalOnly) return null;
  if (booking.vendor.approvalStatus !== "APPROVED") return null;
  return booking.vendor.userId;
}

/** The channels that exist on this booking right now, in the order a person meets them. */
export function channelsFor(booking: ChatBooking): ChatChannel[] {
  return (["CUSTOMER_MERCHANT", "CUSTOMER_DRIVER"] as const).filter(
    (channel) => counterpartFor(booking, channel) !== null,
  );
}

/** True while a finished booking is still inside its support window. */
function withinSupportWindow(booking: ChatBooking, now: Date) {
  const since = booking.lifecycleUpdatedAt?.getTime();
  if (!since) return false;
  return now.getTime() - since <= chatConfig().supportWindowMinutes * 60_000;
}

/**
 * What this actor may do on this channel of this booking.
 *
 * A caller with no relationship to the booking is not told that it exists: the
 * verdict is the same shape as one for a channel that has not opened, and the
 * routes turn both into the same 404.
 */
export function chatAccess(
  booking: ChatBooking,
  channel: ChatChannel,
  actor: ChatActor,
  now = new Date(),
): ChatVerdict {
  const counterpartId = counterpartFor(booking, channel);
  if (!counterpartId) return DENIED;
  const participants = { customerId: booking.userId, counterpartId };

  const isCustomer = actor.userId === booking.userId;
  const isCounterpart = actor.userId === counterpartId &&
    (channel === "CUSTOMER_DRIVER" ? actor.role === "DRIVER" : actor.role === "VENDOR");
  const isOperator = actor.role === "ADMIN" && !isCustomer && !isCounterpart;

  if (!isCustomer && !isCounterpart && !isOperator) return DENIED;

  // An operator reads a conversation to resolve a dispute and never writes into
  // it: someone reading "your General says..." cannot tell who is speaking. An
  // operator who needs to talk to a person opens a support case.
  if (isOperator) {
    return { read: true, send: false, reason: "Operators can read this conversation but reply through support.", participants };
  }

  // Nothing is said about an order nobody has paid for. It would be a free
  // messaging channel to any stranger whose id could be guessed.
  if (booking.paymentStatus !== "PAID") {
    return { read: false, send: false, reason: null, participants: null };
  }

  const finished = TERMINAL.has(booking.status);
  if (finished) {
    // History stays readable: it is the record of what was agreed at the door.
    // Sending stays open only long enough to sort out what went wrong.
    const open = withinSupportWindow(booking, now);
    return {
      read: true,
      send: open,
      reason: open ? null : "This conversation is closed. Open a support case if you still need help.",
      participants,
    };
  }

  if (channel === "CUSTOMER_DRIVER") {
    const active = DRIVER_ACTIVE.has(booking.status);
    return {
      read: true,
      send: active,
      reason: active ? null : "You can message your General once they are on the way.",
      participants,
    };
  }

  const engaged = MERCHANT_ENGAGED.has(booking.merchantStatus);
  return {
    read: true,
    send: engaged,
    reason: engaged ? null : "You can message the store once it has your paid order.",
    participants,
  };
}

/** The reason a conversation should be closed now, or null while it should stay open. */
export function closureReason(booking: ChatBooking, now = new Date()): string | null {
  if (!TERMINAL.has(booking.status)) return null;
  if (withinSupportWindow(booking, now)) return null;
  return booking.status === "CANCELLED"
    ? "The booking was cancelled and the support window has passed."
    : "The booking was completed and the support window has passed.";
}
