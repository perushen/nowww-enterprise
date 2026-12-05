import { activeOfferDeadline } from "@/lib/push/offer-window";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List in-app notifications for the signed-in user */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const url = new URL(req.url);
  const take = Math.min(
    50,
    Math.max(1, Number(url.searchParams.get("take") || 20)),
  );
  const forPush=url.searchParams.get("purpose")==="push";
  const unreadOnly = forPush || url.searchParams.get("unread") === "1";

  try {
    const where = {
      userId: identity.userId,
      ...(unreadOnly ? { read: false } : {}),
    };

    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take:forPush?Math.min(take,5):take,
      }),
      prisma.notification.count({
        where: { userId: identity.userId, read: false },
      }),
    ]);

    if(forPush){
      // The usual inbox retains the audit history. The background worker
      // receives only the current recipient’s still-actionable offers.
      const rows=await Promise.all(notifications.map(async n =>
        n.type==="JOB_OFFER" && !(await activeOfferDeadline(n)) ? null : n));
      return jsonOk({notifications:rows.filter(n=>n!==null),unreadCount});
    }
    return jsonOk({ notifications, unreadCount });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Failed to load notifications"), 500);
  }
}

/** Mark notification(s) as read — body: { id? } or { all: true } */
export async function PATCH(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { id?: string; all?: boolean };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // null and [] are valid JSON: req.json() returns them and the catch
  // above never runs, so a property access on one is an uncaught TypeError.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  try {
    if (body.all) {
      const result = await prisma.notification.updateMany({
        where: { userId: identity.userId, read: false },
        data: { read: true },
      });
      return jsonOk({ updated: result.count });
    }

    if (!body.id) return jsonError("id or all required", 400);
    // An object or number here reached Prisma as a filter and came back as a 500.
    if (typeof body.id !== "string" || body.id.length > 100) return jsonError("id must be a notification id", 400);

    const n = await prisma.notification.findFirst({
      where: { id: body.id, userId: identity.userId },
    });
    if (!n) return jsonError("Not found", 404);

    const updated = await prisma.notification.update({
      where: { id: n.id },
      data: { read: true },
    });
    return jsonOk({ notification: updated });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Update failed"), 500);
  }
}
