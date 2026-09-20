import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { loadChatBooking, reportConversation, REPORT_REASONS } from "@/lib/chat/service";
import { SAFETY_NOTICE } from "@/lib/support";
import { enforce } from "@/lib/rate-limit";
import type { ChatActor, ChatChannel } from "@/lib/chat/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHANNELS: ChatChannel[] = ["CUSTOMER_DRIVER", "CUSTOMER_MERCHANT"];

/**
 * Report what was said in a conversation.
 *
 * Counted against the support allowance rather than the chat one: this opens a
 * case a person has to read, and the cost of that is the same whether it
 * arrives through chat or through the support form.
 */
export async function POST(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "support", actor.userId,
    "You have already reported several conversations. An operator is reading them.");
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
  if (typeof body?.reason !== "string" || !REPORT_REASONS.includes(body.reason as never)) {
    return jsonError("Choose a reason for the report.", 400, { reasons: REPORT_REASONS });
  }

  const booking = await loadChatBooking(bookingId);
  if (!booking) return jsonError("Conversation not found", 404);

  const outcome = await reportConversation({
    booking,
    channel: channel as ChatChannel,
    actor: actor as ChatActor,
    reason: body.reason,
    messageId: typeof body?.messageId === "string" ? body.messageId : undefined,
    detail: body?.detail,
  });
  if (!outcome.ok) return jsonError(outcome.error, outcome.status);

  return jsonOk({
    reference: outcome.reference,
    // Said every time, not only on the first report: this is not an emergency
    // service and nobody should be waiting on it as though it were.
    notice: SAFETY_NOTICE,
    message: outcome.alreadyOpen
      ? `An operator already has this conversation, under ${outcome.reference}.`
      : `Reported. An operator has it under ${outcome.reference}, and this conversation will stop buzzing you.`,
  });
}
