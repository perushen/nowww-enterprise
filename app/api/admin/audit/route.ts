import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";
import type { ActorType, Prisma } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Read-only operational audit.
 *
 * There is deliberately no POST: the trail is append-only, and the only things
 * that append to it are the lifecycle actions themselves.
 */

const ACTORS: ActorType[] = ["CUSTOMER", "MERCHANT", "DRIVER", "OPERATOR", "SYSTEM", "PROVIDER"];

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const bookingId = url.searchParams.get("bookingId")?.trim();
  const event = url.searchParams.get("event")?.trim().toUpperCase();
  const actorRaw = url.searchParams.get("actorType")?.trim().toUpperCase() as ActorType | undefined;
  const actorType = actorRaw && ACTORS.includes(actorRaw) ? actorRaw : undefined;
  const take = Math.min(500, Math.max(1, Number(url.searchParams.get("take") || 100)));

  const where: Prisma.BookingEventWhereInput = {
    ...(bookingId ? { bookingId } : {}),
    ...(event ? { event } : {}),
    ...(actorType ? { actorType } : {}),
  };

  try {
    const [events, byEvent, orderCount, coveredOrders] = await Promise.all([
      prisma.bookingEvent.findMany({
        where,
        // A single booking reads best oldest-first; a general feed reads best newest-first.
        orderBy: { createdAt: bookingId ? "asc" : "desc" },
        take,
        select: {
          id: true, bookingId: true, event: true, actorType: true, actorId: true,
          previousState: true, nextState: true, metadata: true, createdAt: true,
        },
      }),
      prisma.bookingEvent.groupBy({ by: ["event"], _count: { event: true } }),
      prisma.booking.count({ where: { OR: [{ paymentStatus: "PAID" }, { status: "COMPLETED" }] } }),
      prisma.booking.count({
        where: { OR: [{ paymentStatus: "PAID" }, { status: "COMPLETED" }], events: { some: {} } },
      }),
    ]);

    return jsonOk({
      events,
      filters: { bookingId: bookingId ?? null, event: event ?? null, actorType: actorType ?? null, take },
      counts: byEvent
        .map((row) => ({ event: row.event, count: row._count.event }))
        .sort((a, b) => b.count - a.count),
      coverage: {
        // Orders that reached a state worth auditing, and how many actually have
        // a trail. A gap here is a silent audit failure, not a payment failure.
        auditableOrders: orderCount,
        ordersWithHistory: coveredOrders,
        ordersWithoutHistory: orderCount - coveredOrders,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Audit unavailable"), 500);
  }
}
