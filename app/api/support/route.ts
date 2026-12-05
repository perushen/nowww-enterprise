import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage, jsonCreated, jsonError, jsonOk } from "@/lib/api";
import { notifyCustomer } from "@/lib/notifications";
import { recordBookingEvent } from "@/lib/booking-events";
import { enforce } from "@/lib/rate-limit";
import {
  CATEGORIES, SAFETY_NOTICE, actorRoleForBooking, mayRaiseAgainst, openCase, severityFor,
} from "@/lib/support";
import type { SupportCategory } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Raising and reading your own support cases.
 *
 * A customer, merchant or driver only ever sees cases they raised, and only the
 * messages that were not written as internal operator notes.
 */

/** What the form needs, plus the cases this person already has. */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  const cases = await prisma.supportCase.findMany({
    where: { raisedById: identity.userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, reference: true, subject: true, category: true, severity: true,
      status: true, bookingId: true, createdAt: true, resolution: true, resolvedAt: true,
      // Internal notes are excluded by the query, not filtered afterwards.
      messages: {
        where: { internal: false },
        orderBy: { createdAt: "asc" },
        select: { id: true, authorType: true, body: true, createdAt: true },
      },
    },
  });

  return jsonOk({ cases, categories: CATEGORIES, safetyNotice: SAFETY_NOTICE });
}

export async function POST(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { category?: unknown; subject?: unknown; body?: unknown; bookingId?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // `null` and `[]` are valid JSON, so req.json() returns them without throwing
  // and the catch above never runs. Reaching a property on null is a TypeError,
  // which this route does not catch and Next turns into a bare 500.
  // tests/referral-route.mts exists because of exactly this bug on another route.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  // Enough for a real problem, not enough to flood the operator queue.
  const limited = enforce(req, "support", identity.userId, "You have opened several cases already. An operator will reply to them.");
  if (limited) return limited;

  const category = String(body.category || "").toUpperCase() as SupportCategory;
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 160) : "";
  const detail = typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "";
  const bookingId = typeof body.bookingId === "string" && body.bookingId.trim() ? body.bookingId.trim() : null;

  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) {
    return jsonError("Choose what the problem is about", 400);
  }
  if (subject.length < 3) return jsonError("Add a short summary of the problem", 400);
  if (detail.length < 10) return jsonError("Describe what happened so an operator can help", 400);

  // Attaching a case to a stranger's booking would confirm that booking exists.
  if (bookingId && !(await mayRaiseAgainst(identity.userId, identity.role, bookingId))) {
    return jsonError("Order not found", 404);
  }

  try {
    const raisedAs = await actorRoleForBooking(identity.userId, identity.role, bookingId);
    const created = await openCase({
      raisedById: identity.userId, raisedAs, category, subject, body: detail, bookingId,
    });

    if (bookingId) {
      await recordBookingEvent({
        bookingId,
        event: "SUPPORT_OPENED",
        actorType: raisedAs,
        actorId: identity.userId,
        metadata: { reason: "support case", reference: created.reference, category, severity: created.severity },
      });
    }

    await notifyCustomer({
      userId: identity.userId,
      title: `Support case ${created.reference}`,
      body:
        category === "SAFETY"
          ? "Your report has been escalated to a NOWWW operator."
          : "We have your report. An operator will follow up here.",
      type: "SUPPORT_OPENED",
      href: "/support",
    });

    return jsonCreated({
      case: created,
      // Repeated on the response so a client that skipped the form still shows it.
      ...(category === "SAFETY" ? { safetyNotice: SAFETY_NOTICE } : {}),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not open a support case"), 500);
  }
}

/** Add a reply to your own case. */
export async function PATCH(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) return jsonError("Unauthorized", 401);

  let body: { caseId?: unknown; body?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // `null` and `[]` are valid JSON, so req.json() returns them without throwing
  // and the catch above never runs.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  const caseId = typeof body.caseId === "string" ? body.caseId.trim() : "";
  const message = typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "";
  if (!caseId || message.length < 2) return jsonError("Write a reply first", 400);

  const existing = await prisma.supportCase.findUnique({
    where: { id: caseId },
    select: { id: true, raisedById: true, status: true, raisedAs: true, category: true },
  });
  // Scoped to the raiser: replying is not a way to read someone else's case.
  if (!existing || existing.raisedById !== identity.userId) return jsonError("Case not found", 404);
  if (existing.status === "CLOSED") return jsonError("This case is closed. Open a new one.", 409);

  await prisma.supportMessage.create({
    data: { caseId, authorId: identity.userId, authorType: existing.raisedAs, body: message },
  });
  // A reply from the person waiting means the ball is back with the operator.
  await prisma.supportCase.update({
    where: { id: caseId },
    data: { status: existing.status === "WAITING_ON_CUSTOMER" ? "IN_PROGRESS" : existing.status },
  });

  return jsonOk({ ok: true, severity: severityFor(existing.category) });
}
