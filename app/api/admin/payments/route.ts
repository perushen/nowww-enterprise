import { paymentEvidenceRequiresReconciliation } from "@/lib/payment-evidence-types";
import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi, getAdminSession } from "@/lib/auth/admin";
import { amountDueCents } from "@/lib/rewards/redemption";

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

/**
 * recovery.ts records REFUND_REQUESTED with this reason when a store goes quiet
 * on a paid order. It is an escalation marker -- the order is not cancelled and
 * nothing is refunded -- so it is not a refund anybody is owed yet.
 */
const MERCHANT_TIMEOUT_MARKER = "merchant timeout";

type EventMeta = { reason?: unknown; error?: unknown; providerStatus?: unknown } | null;

function metaOf(value: unknown): EventMeta {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as EventMeta) : null;
}

/** The one sentence a failed refund left behind, in the order the writers use. */
function failureReason(metadata: unknown) {
  const m = metaOf(metadata);
  if (!m) return null;
  if (typeof m.reason === "string" && m.reason) return m.reason;
  if (typeof m.error === "string" && m.error) return m.error;
  if (typeof m.providerStatus === "string" && m.providerStatus) return `Provider says the refund is ${m.providerStatus}`;
  return null;
}

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  try {
    const stuckBefore = new Date(Date.now() - STUCK_MS);

    const [needsReview, failed, stuck, paidBookings, refundedBookings, recent, refundRows] = await Promise.all([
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
          id: true, total: true, totalCents: true, creditAppliedCents: true, currency: true, type: true, createdAt: true,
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
      // Every cancelled order still marked paid with no confirmed refund: money
      // a customer is owed. Not only the ones with a REFUND_REQUESTED event --
      // a refund that failed before the provider was even asked (a missing
      // reference, a timeout) leaves only REFUND_FAILED, which the recovery
      // sweep does not retry, so this is the one place it can be seen.
      prisma.booking.findMany({
        where: {
          status: "CANCELLED",
          paymentStatus: "PAID",
          NOT: { events: { some: { event: "REFUND_SUCCEEDED" } } },
        },
        orderBy: { lifecycleUpdatedAt: "desc" },
        take: 100,
        select: {
          id: true, type: true, total: true, totalCents: true, currency: true,
          paymentProvider: true, lifecycleUpdatedAt: true,
          user: { select: { name: true } },
          vendor: { select: { businessName: true } },
          events: {
            where: { event: { in: ["REFUND_REQUESTED", "REFUND_FAILED"] } },
            orderBy: { createdAt: "desc" },
            select: { event: true, metadata: true, createdAt: true },
          },
        },
      }),
    ]);

    // Refunds a customer is owed and has not been confirmed as getting.
    const refunds = refundRows.flatMap((b) => {
      const requests = b.events.filter(
        (e) => e.event === "REFUND_REQUESTED" && metaOf(e.metadata)?.reason !== MERCHANT_TIMEOUT_MARKER,
      );
      const lastFailure = b.events.find((e) => e.event === "REFUND_FAILED") ?? null;
      const reasonFor = requests[0] ? metaOf(requests[0].metadata)?.reason : undefined;
      return [{
        bookingId: b.id,
        type: b.type,
        amountCents: b.totalCents ?? Math.round(b.total * 100),
        currency: b.currency,
        provider: b.paymentProvider,
        customer: b.user?.name ?? null,
        merchant: b.vendor?.businessName ?? null,
        // Never asked for: the cancellation is when it became owed.
        requestedAt: requests[0]?.createdAt ?? b.lifecycleUpdatedAt,
        requestReason: typeof reasonFor === "string" ? reasonFor : null,
        attempts: requests.length,
        state: lastFailure ? ("failed" as const) : requests.length ? ("pending" as const) : ("not_requested" as const),
        lastFailure: lastFailure
          ? { at: lastFailure.createdAt, reason: failureReason(lastFailure.metadata) }
          : null,
      }];
    });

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
    // Against what was due, not the order's value: reward credit the platform
    // funded was never charged to the card, so comparing with the full total
    // flagged every credit-paid order as a mismatch an operator could not fix.
    // amountDueCents is what both checkouts charged and what settlement
    // validation checks; it reads totalCents first, as everything else does.
    const amountMismatches = paidBookings.flatMap((b) => {
      const expected = amountDueCents(b);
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
      needsReview.length + failed.length + stuck.length + refunds.length +
      Object.values(bookings).reduce((sum, list) => sum + list.length, 0);

    return jsonOk({
      exceptions,
      events: { needsReview, failed, stuck },
      bookings,
      refunds,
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
    const event = await prisma.paymentEvent.findUnique({ where: { id }, select: { id: true, detail: true, type: true } });
    if (!event) return jsonError("Payment event not found", 404);
    if(paymentEvidenceRequiresReconciliation(event.type))return jsonError("Reconcile the provider charge or verified refund before closing this held settlement. A note alone cannot release the order.",409);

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
