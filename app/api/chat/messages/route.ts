import { jsonError, jsonOk } from "@/lib/api";
import { resolveIdentity } from "@/lib/auth/identity";
import { history, markRead } from "@/lib/chat/service";
import { enforce } from "@/lib/rate-limit";
import type { ChatActor } from "@/lib/chat/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One page of a conversation, oldest first.
 *
 * `before` is an ISO timestamp from the first message of the page you have,
 * which pages backwards. A conversation id is not a permission: the handler
 * re-reads the booking behind it and asks the policy again on every call.
 */
export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  const limited = enforce(req, "chatPoll", actor.userId);
  if (limited) return limited;

  const url = new URL(req.url);
  const conversationId = url.searchParams.get("conversationId")?.trim();
  if (!conversationId) return jsonError("conversationId required", 400);

  const rawBefore = url.searchParams.get("before");
  const before = rawBefore ? new Date(rawBefore) : undefined;
  if (before && Number.isNaN(before.getTime())) return jsonError("Invalid page cursor", 400);

  const page = await history(conversationId, actor as ChatActor, before);
  if (!page) return jsonError("Conversation not found", 404);
  return jsonOk(page);
}

/** Mark what the other side said as read. */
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
  const conversationId = typeof body?.conversationId === "string" ? body.conversationId.trim() : "";
  if (!conversationId) return jsonError("conversationId required", 400);

  const result = await markRead(conversationId, actor as ChatActor);
  if (!result) return jsonError("Conversation not found", 404);
  return jsonOk(result);
}
