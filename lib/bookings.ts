import { prisma } from "@/lib/prisma";

export type ServiceType =
  | "DELIVERY"
  | "RIDE"
  | "GROCERY"
  | "HOTEL"
  | "FLIGHT"
  | "PHARMACY"
  | "LIQUOR"
  | "CANNABIS"
  | "FASHION"
  | "BEAUTY"
  | "OTHER";

export const SERVICE_TYPES: ServiceType[] = [
  "DELIVERY",
  "RIDE",
  "GROCERY",
  "HOTEL",
  "FLIGHT",
  "PHARMACY",
  "LIQUOR",
  "CANNABIS",
  "FASHION",
  "BEAUTY",
  "OTHER",
];

/** 18+ age-gated categories (ID check at delivery) */
export const AGE_GATED_SERVICES: ServiceType[] = ["LIQUOR", "CANNABIS"];

export function isAgeGated(type: string): boolean {
  return AGE_GATED_SERVICES.includes(type as ServiceType);
}

export function isServiceType(value: string): value is ServiceType {
  return SERVICE_TYPES.includes(value as ServiceType);
}

export type CreateBookingInput = {
  type: ServiceType;
  total: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pickup?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dropoff?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aiAgentLog?: any;
  userName?: string;
  userEmail?: string;
  userPhone?: string;
};

function uniquePhone(seed?: string) {
  const digits = (seed || "").replace(/\D/g, "");
  if (digits.length >= 9)
    return `+${digits.startsWith("27") ? digits : `27${digits.slice(-9)}`}`;
  return `+27${String(Date.now()).slice(-9)}`;
}

export async function upsertGuestUser(input: {
  email?: string;
  phone?: string;
  name?: string;
}) {
  const email =
    input.email?.trim().toLowerCase() || `guest+${Date.now()}@nowww.local`;
  const name = input.name?.trim() || "Guest User";
  const phone = uniquePhone(input.phone);

  try {
    return await prisma.user.upsert({
      where: { email },
      update: {
        name,
        ...(input.phone ? { phone } : {}),
      },
      create: {
        email,
        phone,
        name,
        role: "USER",
      },
    });
  } catch {
    return prisma.user.upsert({
      where: { email },
      update: { name },
      create: {
        email,
        phone:
          `+27${String(Date.now()).slice(-9)}${Math.floor(Math.random() * 90 + 10)}`.slice(
            0,
            13,
          ),
        name,
        role: "USER",
      },
    });
  }
}

export async function createBooking(input: CreateBookingInput) {
  const user = await upsertGuestUser({
    email: input.userEmail,
    phone: input.userPhone,
    name: input.userName,
  });

  return prisma.booking.create({
    data: {
      userId: user.id,
      type: input.type,
      status: "PENDING",
      paymentStatus: "UNPAID",
      currency: "zar",
      total: input.total,
      pickup: input.pickup ?? undefined,
      dropoff: input.dropoff ?? undefined,
      aiAgentLog: input.aiAgentLog ?? undefined,
    },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true } },
    },
  });
}

export async function listBookings(take = 50) {
  return prisma.booking.findMany({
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
