import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pilot analytics, computed from records rather than assembled from guesses.
 *
 * Every number here is derived from a booking, a ledger entry, a lifecycle event
 * or a support case. Where there is not enough data to answer a question, the
 * answer is null and a reason is given — a rate over three orders is not a rate,
 * and reporting it as one is how a pilot talks itself into confidence.
 */

/** Below this, a percentage is noise dressed as a measurement. */
const MIN_SAMPLE = 5;

type Rate = { value: number | null; numerator: number; denominator: number; note?: string };

function rate(numerator: number, denominator: number): Rate {
  if (denominator === 0) return { value: null, numerator, denominator, note: "nothing to measure yet" };
  if (denominator < MIN_SAMPLE) {
    return { value: null, numerator, denominator, note: `only ${denominator} so far, too few to be a rate` };
  }
  return { value: Math.round((numerator / denominator) * 1000) / 10, numerator, denominator };
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;

  const since = new Date(
    Number(new URL(req.url).searchParams.get("days") || 30) > 0
      ? Date.now() - Math.min(365, Number(new URL(req.url).searchParams.get("days") || 30)) * 86_400_000
      : Date.now() - 30 * 86_400_000,
  );

  try {
    const [
      registrations, merchants, drivers, activeDrivers,
      bookings, ledger, supportCases, dispatchEvents, offers,
    ] = await Promise.all([
      prisma.user.groupBy({ by: ["role"], _count: { role: true }, where: { createdAt: { gte: since } } }),
      prisma.vendor.groupBy({ by: ["approvalStatus"], _count: { approvalStatus: true } }),
      prisma.driver.groupBy({ by: ["approvalStatus"], _count: { approvalStatus: true } }),
      prisma.driver.count({
        where: {
          approvalStatus: "APPROVED",
          // Reported a position recently enough to have been dispatchable.
          locationUpdatedAt: { gte: new Date(Date.now() - 86_400_000) },
        },
      }),
      prisma.booking.findMany({
        // A proposal storefront settles no money and delivers no goods, so its
        // orders are demonstrations. Counting them would overstate every rate on
        // this page. The ledger already excludes them, because nothing is posted
        // for a proposal, so only the counts need saying out loud.
        where: { createdAt: { gte: since }, OR: [{ paymentProvider: null }, { paymentProvider: { not: "proposal" } }] },
        select: {
          id: true, type: true, status: true, paymentStatus: true, fulfillment: true,
          vendorId: true, merchantStatus: true, driverId: true, createdAt: true,
        },
      }),
      prisma.ledgerEntry.groupBy({
        by: ["entryType"],
        _sum: { amountCents: true },
        where: { createdAt: { gte: since } },
      }),
      prisma.supportCase.groupBy({
        by: ["severity"],
        _count: { severity: true },
        where: { createdAt: { gte: since } },
      }),
      // Only the pairs needed to time dispatch, not the whole trail.
      prisma.bookingEvent.findMany({
        where: { createdAt: { gte: since }, event: { in: ["DISPATCH_OPENED", "DRIVER_ASSIGNED"] } },
        select: { bookingId: true, event: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.dispatchOffer.groupBy({ by: ["status"], _count: { status: true }, where: { offeredAt: { gte: since } } }),
    ]);

    const paid = bookings.filter((b) => b.paymentStatus === "PAID" || b.paymentStatus === "REFUNDED");
    const withMerchant = paid.filter((b) => b.vendorId);
    const deliveries = paid.filter((b) => b.fulfillment === "delivery" && b.type !== "RIDE");
    const rides = paid.filter((b) => b.type === "RIDE");

    // Time from a job becoming claimable to a driver taking it. Only bookings
    // that reached both states can be measured; the rest are counted as failures
    // elsewhere rather than quietly excluded.
    const opened = new Map<string, number>();
    const assignedAfterMs: number[] = [];
    for (const event of dispatchEvents) {
      if (event.event === "DISPATCH_OPENED") {
        if (!opened.has(event.bookingId)) opened.set(event.bookingId, event.createdAt.getTime());
        continue;
      }
      const openedAt = opened.get(event.bookingId);
      if (openedAt !== undefined) {
        assignedAfterMs.push(event.createdAt.getTime() - openedAt);
        opened.delete(event.bookingId);
      }
    }

    const ledgerBy = (type: string) =>
      Math.abs(ledger.find((l) => l.entryType === type)?._sum.amountCents ?? 0);

    const dispatchOpenedCount = new Set(
      dispatchEvents.filter((e) => e.event === "DISPATCH_OPENED").map((e) => e.bookingId),
    ).size;
    const openedIds = new Set(dispatchEvents.filter(e => e.event === "DISPATCH_OPENED").map(e => e.bookingId));
    const dispatchAssignedCount = new Set(
      dispatchEvents.filter(e => e.event === "DRIVER_ASSIGNED" && openedIds.has(e.bookingId)).map(e => e.bookingId),
    ).size;

    const count = (rows: Array<{ _count: Record<string, number> }>, key: string, value: string) =>
      rows.find((r) => (r as unknown as Record<string, string>)[key] === value)
        ? Object.values(rows.find((r) => (r as unknown as Record<string, string>)[key] === value)!._count)[0]
        : 0;

    return jsonOk({
      window: { since: since.toISOString(), days: Math.round((Date.now() - since.getTime()) / 86_400_000) },

      people: {
        registrations: registrations.reduce((sum, r) => sum + r._count.role, 0),
        byRole: Object.fromEntries(registrations.map((r) => [r.role, r._count.role])),
        merchantsApproved: count(merchants, "approvalStatus", "APPROVED"),
        merchantsAwaiting: count(merchants, "approvalStatus", "SUBMITTED") + count(merchants, "approvalStatus", "UNDER_REVIEW"),
        driversApproved: count(drivers, "approvalStatus", "APPROVED"),
        driversAwaiting: count(drivers, "approvalStatus", "SUBMITTED") + count(drivers, "approvalStatus", "UNDER_REVIEW"),
        // Approved and seen in the last day, which is the closest honest proxy
        // for "actually working" that the data supports.
        driversActiveLast24h: activeDrivers,
      },

      funnel: {
        orderRequests: bookings.length,
        paidOrders: paid.length,
        paymentConversion: rate(paid.length, bookings.length),
        merchantAcceptance: rate(
          withMerchant.filter((b) => b.merchantStatus === "PREPARING" || b.merchantStatus === "READY").length,
          withMerchant.filter((b) => b.paymentStatus === "PAID" || b.paymentStatus === "REFUNDED").length,
        ),
        dispatchSuccess: rate(dispatchAssignedCount, dispatchOpenedCount),
        deliveryCompletion: rate(deliveries.filter((b) => b.status === "COMPLETED").length, deliveries.length),
        rideCompletion: rate(rides.filter((b) => b.status === "COMPLETED").length, rides.length),
        cancellation: rate(bookings.filter((b) => b.status === "CANCELLED").length, bookings.length),
        refund: rate(bookings.filter((b) => b.paymentStatus === "REFUNDED").length, paid.length),
      },

      dispatch: {
        openedCount: dispatchOpenedCount,
        assignedCount: dispatchAssignedCount,
        medianSecondsToAssign: assignedAfterMs.length
          ? Math.round((median(assignedAfterMs) ?? 0) / 1000)
          : null,
        measuredFrom: assignedAfterMs.length,
        offers: Object.fromEntries(dispatchOffers(offers)),
      },

      // Straight from the ledger. Nothing here is derived from booking JSON.
      money: {
        currency: "ZAR",
        grossCents: ledgerBy("CHARGE"),
        merchandiseCents: ledgerBy("MERCHANDISE"),
        transportHeldCents: ledgerBy("TRANSPORT"),
        driverEarningsCents: ledgerBy("DRIVER_EARNING"),
        platformRevenueCents: ledgerBy("PLATFORM_FEE"),
        refundedCents: ledgerBy("REFUND"),
        note:
          ledger.length === 0
            ? "No ledger entries in this window. Orders paid before the ledger existed are not counted here."
            : undefined,
      },

      support: {
        total: supportCases.reduce((sum, c) => sum + c._count.severity, 0),
        bySeverity: Object.fromEntries(supportCases.map((c) => [c.severity, c._count.severity])),
      },

      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Analytics unavailable"), 500);
  }
}

function dispatchOffers(rows: Array<{ status: string; _count: { status: number } }>) {
  return rows.map((r) => [r.status, r._count.status] as const);
}
