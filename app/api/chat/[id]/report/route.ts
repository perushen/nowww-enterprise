import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { jsonCreated, jsonError } from "@/lib/api";
import { enforce } from "@/lib/rate-limit";
import { recordBookingEvent } from "@/lib/booking-events";
import { notifyCustomer, scheduleNotificationDelivery } from "@/lib/notifications";
import { SAFETY_NOTICE, openCase } from "@/lib/support";
import { ChatRequestError, readChatRequest } from "@/lib/chat-request";
import { loadThread } from "@/lib/chat-access";
import type { SupportCategory } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Reporting a message or a thread.
 *
 * This is a support case, not a new mechanism: an operator already has a queue,
 * a severity model and a reference the person can quote. Severity stays the
 * platform's decision, so a safety report is critical however calmly it was
 * written.
 *
 * Nothing is announced in the thread. Telling someone they have been reported
 * for a safety concern can escalate the thing being reported, and the person
 * reported may be on their way to the reporter's door.
 */

/** The two things a report can be about. Anything else is a support case. */
const REPORT_CATEGORIES: SupportCategory[] = ["SAFETY", "OTHER"];

export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const limited = enforce(req, "support", identity.userId, "You have reported this already. An operator will look at it.");
  if (limited) return limited;
  let body: { reason?: unknown; category?: unknown; messageId?: unknown };
  try { body = await readChatRequest(req, ["reason", "category", "messageId"]); }
  catch (error) {
    return jsonError(error instanceof ChatRequestError ? error.message : "Invalid JSON", error instanceof ChatRequestError ? error.status : 400);
  }

  const category = (String(body.category || "OTHER").toUpperCase() as SupportCategory);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 2000) : "";
  const messageId = typeof body.messageId === "string" ? body.messageId.trim() : "";

  if (!REPORT_CATEGORIES.includes(category)) return jsonError("category must be SAFETY or OTHER", 400);
  if (reason.length < 10) return jsonError("Tell an operator what happened so they can act on it", 400);

  try {
    const response = await prisma.$transaction(async db => {
      const reference = await db.conversation.findUnique({ where: { id }, select: { bookingId: true } });
      if (!reference) return jsonError("Conversation not found", 404);
      await db.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${reference.bookingId} FOR UPDATE`;
      await db.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} FOR UPDATE`;
      const thread = await loadThread(id, identity.userId, db);
      if (!thread) return jsonError("Conversation not found", 404);

      // Quoted into the case, because an operator cannot judge a report without
      // the message it is about — and cannot be asked to read the whole thread
      // looking for it.
      let quoted: string | null = null;
      if (messageId) {
        const message = await db.message.findFirst({
          where: { id: messageId, conversationId: id, createdAt: { gte: thread.me.joinedAt } },
          select: { body: true, senderType: true, createdAt: true },
        });
        if (message) {
          quoted = `Reported message (${message.senderType.toLowerCase()}, ${message.createdAt.toISOString()}): ${message.body}`;
        }
      }

      const created = await openCase({
        raisedById: identity.userId,
        raisedAs: thread.actorType,
        category,
        subject: `Chat report — ${thread.conversation.kind.toLowerCase().replace(/_/g, " ")}`,
        body: [reason, quoted, `Conversation: ${id}`].filter(Boolean).join("\n\n"),
        bookingId: thread.conversation.bookingId,
      }, db);

      await db.conversation.update({
        where: { id },
        data: { flaggedAt: thread.conversation.flaggedAt ?? new Date() },
      });

      await recordBookingEvent({
        bookingId: thread.conversation.bookingId,
        event: "CHAT_REPORTED",
        actorType: thread.actorType,
        actorId: identity.userId,
        // The reference, not the words. An operational export is not a transcript.
        metadata: { kind: thread.conversation.kind, reference: created.reference, category, messageId: messageId || null },
      }, db);

      await notifyCustomer({
        userId: identity.userId,
        title: `Report received — ${created.reference}`,
        body:
          category === "SAFETY"
            ? "Your safety report has been escalated to a NOWWW operator."
            : "An operator will review this chat and follow up in support.",
        type: "CHAT_REPORTED",
        href: "/support",
      }, db);

      return jsonCreated({
        case: created,
        ...(category === "SAFETY" ? { safetyNotice: SAFETY_NOTICE } : {}),
      });
    });
    if (response.status === 201) scheduleNotificationDelivery();
    return response;
  } catch (err) {
    console.error("[chat.report]", err instanceof Error ? err.name : typeof err);
    return jsonError("Could not send that report", 500);
  }
}
