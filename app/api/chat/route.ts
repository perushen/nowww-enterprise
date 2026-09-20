import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { channelSummaries, loadChatBooking, sendMessage, setMuted } from "@/lib/chat/service";
import { enforce } from "@/lib/rate-limit";
import type { ChatActor, ChatChannel } from "@/lib/chat/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHANNELS: ChatChannel[] = ["CUSTOMER_DRIVER", "CUSTOMER_MERCHANT"];

/**
 * The conversations on one booking.
 *
 * Returns a channel whether or not anyone has used it yet, so the app can offer
 * "message your General" before the first word is said, and can say why the box
 * is disabled when it is.
 */
export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "chatPoll", actor.userId);
  if (limited) return limited;

  const bookingId = new URL(req.url).searchParams.get("bookingId")?.trim();
  if (!bookingId) return jsonError("bookingId required", 400);

  const booking = await loadChatBooking(bookingId);
  // A booking this person has nothing to do with is not confirmed to exist.
  if (!booking) return jsonError("Booking not found", 404);

  const channels = await channelSummaries(booking, actor as ChatActor);
  if (!channels.length) return jsonError("Booking not found", 404);
  return jsonOk({ bookingId, channels });
}

/** Say something to the other side of a booking. */
export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "chat", actor.userId, "You are sending messages very quickly. Wait a moment.");
  if (limited) return limited;

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const bookingId = typeof body?.bookingId === "string" ? body.bookingId.trim() : "";
  const channel = typeof body?.channel === "string" ? body.channel : "";
  if (!bookingId) return jsonError("bookingId required", 400);
  if (!CHANNELS.includes(channel as ChatChannel)) return jsonError("Choose a valid conversation", 400);

  const booking = await loadChatBooking(bookingId);
  if (!booking) return jsonError("Conversation not found", 404);

  const outcome = await sendMessage({
    booking,
    channel: channel as ChatChannel,
    actor: actor as ChatActor,
    body: body?.body,
  });
  if (!outcome.ok) return jsonError(outcome.error, outcome.status);

  return jsonOk({
    conversationId: outcome.conversationId,
    message: outcome.message,
    // Said plainly rather than left for the sender to notice: they typed a
    // number and it did not go through as written.
    notice: outcome.message.redacted
      ? "Contact details were removed. Keep the conversation in nowww so it stays on the record."
      : null,
  });
}

/** Stop, or resume, being buzzed by a conversation. */
export async function PATCH(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "chatPoll", actor.userId);
  if (limited) return limited;

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const bookingId = typeof body?.bookingId === "string" ? body.bookingId.trim() : "";
  const channel = typeof body?.channel === "string" ? body.channel : "";
  if (!bookingId) return jsonError("bookingId required", 400);
  if (!CHANNELS.includes(channel as ChatChannel)) return jsonError("Choose a valid conversation", 400);
  if (typeof body?.muted !== "boolean") return jsonError("muted must be true or false", 400);

  const booking = await loadChatBooking(bookingId);
  if (!booking) return jsonError("Conversation not found", 404);

  const result = await setMuted({
    booking,
    channel: channel as ChatChannel,
    actor: actor as ChatActor,
    muted: body.muted,
  });
  if (!result) return jsonError("Conversation not found", 404);
  return jsonOk(result);
}
