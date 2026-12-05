import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const identity = await resolveIdentity(req);
    if (!identity) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: identity.userId },
      include: {
        vendorProfile: {
          include: { _count: { select: { products: true } } },
        },
        driverProfile: true,
        _count: { select: { bookings: true, orders: true } },
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      user,
      mode: identity.mode,
      portals: {
        customer: user.role === "USER" || user.role === "ADMIN",
        merchant: user.role === "VENDOR" || !!user.vendorProfile,
        driver: user.role === "DRIVER" || !!user.driverProfile,
        admin: user.role === "ADMIN",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
