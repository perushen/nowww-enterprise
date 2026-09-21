import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { notifyCustomer } from "@/lib/notifications";
import type { SupportStatus } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The operator's support queue.
 *
 * Ordered so that the cases a person could be harmed by come first, regardless
 * of when they arrived.
 */

const STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"] as const;
const SEVERITY_RANK = { CRITICAL: 0, HIGH: 1, NORMAL: 2, LOW: 3 } as const;

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status")?.toUpperCase();
  const status = STATUSES.includes(statusParam as SupportStatus) ? (statusParam as SupportStatus) : null;

  try {
    const rows = await prisma.supportCase.findMany({
      where: status ? { status } : { status: { notIn: ["RESOLVED", "CLOSED"] } },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true, reference: true, subject: true, category: true, severity: true,
        status: true, assignedTo: true, bookingId: true, raisedAs: true,
        createdAt: true, updatedAt: true, resolution: true,
        raisedBy: { select: { name: true, email: true, phone: true } },
        booking: { select: { id: true, type: true, status: true, paymentStatus: true } },
        messages: {
          orderBy: { createdAt: "asc" },
          select: { id: true, authorType: true, body: true, internal: true, createdAt: true },
        },
      },
    });

    // Severity first, then age. A safety report from ten minutes ago outranks a
    // lost item from yesterday.
    const cases = rows.sort((a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      a.createdAt.getTime() - b.createdAt.getTime(),
    );

    const [open, critical, unassigned] = await Promise.all([
      prisma.supportCase.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      prisma.supportCase.count({ where: { severity: "CRITICAL", status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      prisma.supportCase.count({ where: { assignedTo: null, status: { notIn: ["RESOLVED", "CLOSED"] } } }),
    ]);

    return jsonOk({ cases, counts: { open, critical, unassigned }, checkedAt: new Date().toISOString() });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Support queue unavailable"), 500);
  }
}

/** Reply, note, assign, or resolve. */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);
  const operator = session.email || "operator";

  let body: { caseId?: unknown; action?: unknown; body?: unknown; status?: unknown };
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

  const caseId = typeof body.caseId === "string" ? body.caseId.trim() : "";
  const action = String(body.action || "").toLowerCase();
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "";

  if (!caseId || !["reply", "note", "assign", "status"].includes(action)) {
    return jsonError("Provide a case and an action of reply, note, assign or status", 400);
  }

  const existing = await prisma.supportCase.findUnique({
    where: { id: caseId },
    select: { id: true, reference: true, raisedById: true, status: true },
  });
  if (!existing) return jsonError("Case not found", 404);

  try {
    if (action === "reply" || action === "note") {
      if (text.length < 2) return jsonError("Write something first", 400);
      const internal = action === "note";
      await prisma.supportMessage.create({
        data: { caseId, authorId: operator, authorType: "OPERATOR", body: text, internal },
      });
      await prisma.supportCase.update({
        where: { id: caseId },
        data: { status: existing.status === "OPEN" ? "IN_PROGRESS" : existing.status },
      });
      // A note is for the operator. Telling the customer about it would defeat
      // the point of it being internal.
      if (!internal) {
        await notifyCustomer({
          userId: existing.raisedById,
          title: `Reply on ${existing.reference}`,
          body: "A NOWWW operator has replied to your support case.",
          type: "SUPPORT_REPLY",
          href: "/support",
        });
      }
      return jsonOk({ ok: true, internal });
    }

    if (action === "assign") {
      await prisma.supportCase.update({
        where: { id: caseId },
        data: { assignedTo: operator, status: existing.status === "OPEN" ? "IN_PROGRESS" : existing.status },
      });
      return jsonOk({ ok: true, assignedTo: operator });
    }

    const next = String(body.status || "").toUpperCase() as SupportStatus;
    if (!STATUSES.includes(next)) return jsonError("Choose a valid status", 400);
    // Closing a case is the operator saying it is dealt with, so it needs a
    // reason the person who raised it can read.
    if ((next === "RESOLVED" || next === "CLOSED") && text.length < 3) {
      return jsonError("A resolution is required to resolve or close a case", 400);
    }

    await prisma.supportCase.update({
      where: { id: caseId },
      data: {
        status: next,
        ...(text ? { resolution: text } : {}),
        ...(next === "RESOLVED" || next === "CLOSED" ? { resolvedAt: new Date() } : { resolvedAt: null }),
      },
    });

    if (next === "RESOLVED" || next === "CLOSED") {
      await prisma.supportMessage.create({
        data: { caseId, authorId: operator, authorType: "OPERATOR", body: text },
      });
      await notifyCustomer({
        userId: existing.raisedById,
        title: `${existing.reference} ${next.toLowerCase()}`,
        body: text.slice(0, 200),
        type: "SUPPORT_RESOLVED",
        href: "/support",
      });
    }

    return jsonOk({ ok: true, status: next });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not update the case"), 500);
  }
}
