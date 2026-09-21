import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Payment reconciliation for operators.
 *
 * Every check below compares two independent records against each other: the
 * booking's own payment state, and the durable provider events. Anything the
 * system decided on its own is not listed; only disagreements and decisions a
 * person still owes are.
 */

/** An event still in RECEIVED after this long never finished processing. */
const STUCK_MS = 15 * 60_000;

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  try {
    const stuckBefore = new Date(Date.now() - STUCK_MS);

    const [needsReview, failed, stuck, paidBookings, refundedBookings, recent] = await Promise.all([
      prisma.paymentEvent.findMany({
        where: { status: "NEEDS_REVIEW" },
        orderBy: { receivedAt: "desc" },
        take: 100,
      }),
      prisma.paymentEvent.findMany({
        where: { status: "FAILED" },
        orderBy: { receivedAt: "desc" },
        take: 100,
      }),
      prisma.paymentEvent.findMany({
        where: { status: "RECEIVED", receivedAt: { lt: stuckBefore } },
        orderBy: { receivedAt: "asc" },
        take: 100,
      }),
      prisma.booking.findMany({
        where: { paymentStatus: "PAID" },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
          id: true, total: true, totalCents: true, currency: true, type: true, createdAt: true,
          paymentProvider: true, stripeSessionId: true, status: true,
          paymentEvents: { select: { id: true, status: true, amountCents: true, currency: true } },
          ledgerEntries: { select: { amountCents: true, entryType: true } },
          orderLines: { select: { lineTotalCents: true } },
        },
      }),
      prisma.booking.findMany({
        where: { paymentStatus: "REFUNDED" },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true, total: true, createdAt: true,
          paymentEvents: { select: { type: true, status: true } },
        },
      }),
      prisma.paymentEvent.findMany({
        orderBy: { receivedAt: "desc" },
        take: 40,
      }),
    ]);

    // Paid, but nothing durable says why. Demo settlements and rows that predate
    // event recording land here; so would a payment applied by hand.
    const unbackedPayments = paidBookings
      .filter((b) => !b.paymentEvents.some((e) => e.status === "PROCESSED"))
      .map((b) => ({
        bookingId: b.id, total: b.total, currency: b.currency, type: b.type,
        provider: b.paymentProvider, createdAt: b.createdAt,
        reason: b.paymentEvents.length
          ? "Provider events exist but none settled this order"
          : "No provider event recorded for a paid order",
      }));

    // The two records disagree about how much was taken.
    const amountMismatches = paidBookings.flatMap((b) => {
      const expected = Math.round(b.total * 100);
      return b.paymentEvents
        .filter((e) => e.status === "PROCESSED" && e.amountCents != null && e.amountCents !== expected)
        .map((e) => ({
          bookingId: b.id, expectedCents: expected, eventCents: e.amountCents,
          reason: "Settled amount does not match the order total",
        }));
    });

    const currencyMismatches = paidBookings.flatMap((b) =>
      b.paymentEvents
        .filter((e) => e.status === "PROCESSED" && e.currency && e.currency !== b.currency.toLowerCase())
        .map((e) => ({
          bookingId: b.id, expected: b.currency, event: e.currency,
          reason: "Settled currency does not match the order",
        })),
    );

    // Money arrived but nothing accounts for where it goes.
    const missingLedger = paidBookings
      .filter((b) => b.ledgerEntries.length === 0)
      .map((b) => ({
        bookingId: b.id, total: b.total, currency: b.currency, createdAt: b.createdAt,
        reason: "Paid order has no ledger entries",
      }));

    // A settled booking's entries must sum to zero once the trip has completed.
    // Before completion the transport fee is deliberately held, which is a
    // balanced position too, so only a non-zero sum is a fault.
    const ledgerImbalances = paidBookings
      .filter((b) => b.ledgerEntries.length > 0)
      .map((b) => ({
        bookingId: b.id,
        balanceCents: b.ledgerEntries.reduce((sum, e) => sum + e.amountCents, 0),
        status: b.status,
      }))
      .filter((b) => b.balanceCents !== 0)
      .map((b) => ({
        bookingId: b.bookingId,
        expectedCents: 0,
        eventCents: b.balanceCents,
        reason: `Ledger entries do not balance for a ${String(b.status).toLowerCase()} order`,
      }));

    // The integer amount is authoritative; the legacy float must agree with it.
    const centsDrift = paidBookings
      .filter((b) => b.totalCents != null && b.totalCents !== Math.round(b.total * 100))
      .map((b) => ({
        bookingId: b.id,
        expectedCents: Math.round(b.total * 100),
        eventCents: b.totalCents,
        reason: "Stored minor units disagree with the legacy total",
      }));

    // Goods can never exceed what the customer actually paid.
    const lineOverruns = paidBookings
      .map((b) => ({
        bookingId: b.id,
        expectedCents: b.totalCents ?? Math.round(b.total * 100),
        eventCents: b.orderLines.reduce((sum, l) => sum + l.lineTotalCents, 0),
      }))
      .filter((b) => b.eventCents > b.expectedCents)
      .map((b) => ({ ...b, reason: "Order lines total more than the order itself" }));

    const unbackedRefunds = refundedBookings
      .filter((b) => !b.paymentEvents.some((e) => e.type.includes("refund") && e.status === "PROCESSED"))
      .map((b) => ({
        bookingId: b.id, total: b.total, createdAt: b.createdAt,
        reason: "Order is refunded with no completed refund event",
      }));

    const bookings = {
      unbackedPayments, amountMismatches, currencyMismatches, unbackedRefunds,
      missingLedger, ledgerImbalances, centsDrift, lineOverruns,
    };
    const exceptions =
      needsReview.length + failed.length + stuck.length +
      Object.values(bookings).reduce((sum, list) => sum + list.length, 0);

    return jsonOk({
      exceptions,
      events: { needsReview, failed, stuck },
      bookings,
      recent,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Reconciliation unavailable"), 500);
  }
}

/** Close an exception. The note is the audit trail, so it is required. */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const session = await getAdminSession(req);

  let body: { id?: string; action?: string; note?: string };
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

  const id = typeof body.id === "string" ? body.id.trim() : "";
  const action = String(body.action || "").toLowerCase();
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

  if (!id || !["resolve", "dismiss"].includes(action)) {
    return jsonError("Provide a payment event id and an action of resolve or dismiss", 400);
  }
  if (note.length < 3) {
    return jsonError("A note is required to close a payment exception", 400);
  }

  try {
    const event = await prisma.paymentEvent.findUnique({ where: { id }, select: { id: true, detail: true } });
    if (!event) return jsonError("Payment event not found", 404);

    const who = session.email || "operator";
    const updated = await prisma.paymentEvent.update({
      where: { id },
      data: {
        status: action === "resolve" ? "PROCESSED" : "IGNORED",
        detail: `${event.detail ? event.detail + " · " : ""}${action === "resolve" ? "Resolved" : "Dismissed"} by ${who}: ${note}`,
        processedAt: new Date(),
      },
    });
    return jsonOk({ ok: true, id: updated.id, status: updated.status });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Could not close the exception"), 500);
  }
}
