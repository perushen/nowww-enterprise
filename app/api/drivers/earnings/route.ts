import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { driverKeepRate } from "@/lib/ledger";
import { areaOf } from "@/lib/driver-view";

export const runtime = "nodejs";

/**
 * Earnings are read from the ledger, not reconstructed from booking JSON.
 *
 * A refund reverses the driver's entry, so a reversed trip nets to zero here
 * without any special case. Trips completed before the ledger existed have no
 * entries and therefore show zero; reconciliation reports them as unbacked.
 */
function placeAddress(place: unknown): string | undefined {
  const address = place && typeof place === "object" ? (place as { address?: unknown }).address : undefined;
  return typeof address === "string" ? address : undefined;
}

export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Unauthorized", 401);
  if (!requireRole(actor, ["DRIVER"])) return jsonError("Drivers only", 403);

  const driver = await prisma.driver.findUnique({ where: { userId: actor.userId } });
  if (!driver) return jsonError("Not onboarded", 404);

  const rows = await prisma.booking.findMany({
    where: { driverId: driver.id, status: "COMPLETED", paymentStatus: "PAID" },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true, type: true, lifecycleUpdatedAt: true,
      pickup: true, dropoff: true, paymentStatus: true,
    },
  });

  const entries = rows.length
    ? await prisma.ledgerEntry.findMany({
        where: { bookingId: { in: rows.map((r) => r.id) } },
        select: { bookingId: true, entryType: true, amountCents: true, driverId: true, reference: true },
      })
    : [];

  const perBooking = new Map<string, { grossCents: number; netCents: number }>();
  for (const entry of entries) {
    const acc = perBooking.get(entry.bookingId) ?? { grossCents: 0, netCents: 0 };
    // The release and its reversal both carry ":transport-release", so a
    // refunded trip cancels itself out.
    if (entry.reference.includes(":transport-release")) acc.grossCents += entry.amountCents;
    // Driver entries are negative when owed, so the sign is flipped here.
    if (entry.driverId === driver.id) acc.netCents += -entry.amountCents;
    perBooking.set(entry.bookingId, acc);
  }

  const now=new Date();
  // History is paged for the screen. Metrics are independent database
  // aggregates over the entire cohort and completion window, never this page.
  const totals=async(since:number)=>{
    const cohort={driverId:driver.id,status:"COMPLETED" as const,paymentStatus:"PAID" as const,lifecycleUpdatedAt:{gte:new Date(since),lte:now}};
    const [trips,gross,net]=await Promise.all([
      prisma.booking.count({where:cohort}),
      prisma.ledgerEntry.aggregate({where:{booking:cohort,reference:{contains:":transport-release"}},_sum:{amountCents:true}}),
      prisma.ledgerEntry.aggregate({where:{booking:cohort,driverId:driver.id},_sum:{amountCents:true}}),
    ]);
    return {trips,gross:(gross._sum.amountCents??0)/100,net:-(net._sum.amountCents??0)/100};
  };

  // Midnight in South Africa, not on the server: Vercel runs in UTC, so "today"
  // reset at 02:00 local time. SAST is UTC+2 all year, with no daylight saving.
  const SAST_MS = 2 * 3600000;
  const today = new Date(Math.floor((now.getTime() + SAST_MS) / 86400000) * 86400000 - SAST_MS);
  const weekStart=now.getTime()-7*86400000;
  const [todayTotals,weekTotals,allTotals]=await Promise.all([totals(today.getTime()),totals(weekStart),totals(0)]);

  return jsonOk({
    earnings: {
      today: todayTotals,
      week: weekTotals,
      allTime: allTotals,
      keepRate: driverKeepRate(),
      currency: "ZAR",
      source: "ledger",
      cohort:"Completed trips with confirmed payment",
      checkedAt:now.toISOString(),
      weekWindow:{from:new Date(weekStart).toISOString(),to:now.toISOString()},
    },
    recent: rows.slice(0, 20).map((b) => ({
      id: b.id,
      type: b.type,
      total: (perBooking.get(b.id)?.netCents ?? 0) / 100,
      paymentStatus: b.paymentStatus,
      createdAt: b.lifecycleUpdatedAt,
      // The area, not the door. These are finished jobs, and a history of exact
      // customer addresses and coordinates is not something a General holds
      // once the handover is done (lib/driver-view.ts applies the same rule
      // before a job is accepted).
      pickup: { address: areaOf(placeAddress(b.pickup)) },
      dropoff: { address: areaOf(placeAddress(b.dropoff)) },
    })),
  });
}
