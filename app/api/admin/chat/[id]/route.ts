import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { recordBookingEvent } from "@/lib/booking-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * An operator reading a private conversation.
 *
 * Sometimes necessary — a safety report is unanswerable otherwise. So it is
 * allowed, and it leaves a mark: the read is written to the booking's append-only
 * trail with the operator's own identity before the messages are returned. An
 * operator who reads a thread cannot later be indistinguishable from one who
 * did not.
 *
 * Reading is all it is. There is no write verb here: an operator replies through
 * the support case, which the person raising it can actually see.
 */
export async function GET(req: Request, { params }: Params) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const { id } = await params;

  try {
    const conversation = await prisma.conversation.findUnique({
      where: { id },
      select: {
        id: true, bookingId: true, kind: true, status: true,
        closesAt: true, closedAt: true, closedReason: true, flaggedAt: true,
        createdAt: true, lastMessageAt: true,
        participants: {
          select: { actorType: true, displayName: true, joinedAt: true, leftAt: true, blockedAt: true, muted: true, lastReadAt: true },
        },
        messages: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 500,
          select: { id: true, senderType: true, kind: true, body: true, redacted: true, createdAt: true },
        },
      },
    });
    if (!conversation) return jsonError("Conversation not found", 404);

    const session = await getAdminSession(req);
    await recordBookingEvent({
      bookingId: conversation.bookingId,
      event: "CHAT_READ_BY_OPERATOR",
      actorType: "OPERATOR",
      actorId: session.email ?? null,
      metadata: { conversationId: id, messages: conversation.messages.length },
    });

    return jsonOk({ conversation });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load this conversation"), 500);
  }
}
