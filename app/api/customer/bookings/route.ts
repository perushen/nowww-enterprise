import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Customer's own bookings only */
export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["USER", "VENDOR", "DRIVER"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: identity.userId },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        driver: {
          select: {
            vehicle: true,
            status: true,
            user: { select: { name: true, phone: true } },
          },
        },
      },
    });
    return NextResponse.json({ bookings });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
