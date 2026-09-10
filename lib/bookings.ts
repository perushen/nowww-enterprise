import { prisma } from "@/lib/prisma";
export type { ServiceType } from "@/lib/service-types";
export {
  SERVICE_TYPES,
  AGE_GATED_SERVICES,
  isAgeGated,
  isServiceType,
} from "@/lib/service-types";

// upsertGuestUser and createBooking were removed with POST /api/bookings.
//
// createBooking took the order total from the caller, and upsertGuestUser
// created or updated an account from caller-supplied contact details. Both
// only existed to serve that endpoint. Orders are now created from a signed,
// server-priced quote, and accounts from verified registration.

export async function listBookings(
  take = 50,
  opts?: { userId?: string; includeOtp?: boolean },
) {
  const rows = await prisma.booking.findMany({
    where: opts?.userId ? { userId: opts.userId } : undefined,
    orderBy: { createdAt: "desc" },
    take,
    include: {
      user: { select: { name: true, email: true, phone: true } },
      driver: {
        select: {
          id: true,
          vehicle: true,
          status: true,
          currentLat: true,
          currentLng: true,
          user: { select: { name: true } },
        },
      },
    },
  });

  if (opts?.includeOtp) return rows;

  // Enterprise: never leak handover OTP in list/admin bulk payloads
  const { stripOtpFromList } = await import("@/lib/otp");
  return stripOtpFromList(rows);
}

export async function getDashboardStats() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [
    bookingsToday,
    totalUsers,
    activeVendors,
    onlineDrivers,
    recentBookings,
    paidAgg,
    byType,
  ] = await Promise.all([
    prisma.booking.count({ where: { createdAt: { gte: startOfDay } } }),
    prisma.user.count(),
    prisma.vendor.count(),
    prisma.driver.count({ where: { status: { in: ["ONLINE", "BUSY"] } } }),
    listBookings(8),
    prisma.booking.aggregate({
      where: { paymentStatus: "PAID" },
      _sum: { total: true },
      _count: true,
    }),
    prisma.booking.groupBy({
      by: ["type"],
      _count: { type: true },
    }),
  ]);

  const gmv = paidAgg._sum.total ?? 0;
  const typeCounts = byType.map((t) => ({
    type: t.type,
    count: t._count.type,
  }));
  const totalTyped = typeCounts.reduce((s, t) => s + t.count, 0) || 1;
  const serviceMix = typeCounts.map((t) => ({
    name: t.type,
    pct: Math.round((t.count / totalTyped) * 100),
  }));

  return {
    stats: {
      bookingsToday,
      totalUsers,
      activeVendors,
      onlineDrivers,
      gmv,
      paidCount: paidAgg._count,
    },
    recentBookings,
    serviceMix:
      serviceMix.length > 0
        ? serviceMix
        : [
            { name: "RIDE", pct: 0 },
            { name: "GROCERY", pct: 0 },
            { name: "LIQUOR", pct: 0 },
            { name: "CANNABIS", pct: 0 },
          ],
  };
}
