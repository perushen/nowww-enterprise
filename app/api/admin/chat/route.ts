import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import { chatConfig } from "@/lib/pilot-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What an operator can see about conversations without reading any of them.
 *
 * Deliberately a list of threads and not a list of messages. An operator needs to
 * know which conversations need attention; reading one is a separate, audited act.
 */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const flaggedOnly = url.searchParams.get("flagged") === "true";

  try {
    const rows = await prisma.conversation.findMany({
      where: flaggedOnly ? { flaggedAt: { not: null } } : {},
      // Flagged first, then the most recently active.
      orderBy: [{ flaggedAt: "desc" }, { lastMessageAt: "desc" }],
      take: 100,
      select: {
        id: true, bookingId: true, kind: true, status: true,
        closesAt: true, closedAt: true, closedReason: true,
        flaggedAt: true, lastMessageAt: true, createdAt: true,
        booking: { select: { id: true, type: true, status: true, paymentStatus: true, fulfillment: true } },
        participants: {
          select: { actorType: true, displayName: true, blockedAt: true, leftAt: true, muted: true },
        },
        _count: { select: { messages: true } },
      },
    });

    const flagged = rows.filter((row) => row.flaggedAt).length;
    const blocked = rows.filter((row) => row.participants.some((p) => p.blockedAt)).length;

    return jsonOk({
      conversations: rows.map((row) => ({
        ...row,
        messages: row._count.messages,
        _count: undefined,
      })),
      summary: {
        // Stated windows rather than bare numbers: these are the 100 most
        // recently active threads, not every thread that has ever existed.
        window: "100 most recently active conversations",
        flagged,
        blocked,
        retentionDays: chatConfig().retentionDays,
        supportWindowMinutes: chatConfig().supportWindowMinutes,
      },
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not load conversations"), 500);
  }
}
