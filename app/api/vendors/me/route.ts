import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { getErrorMessage } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["VENDOR"])) {
    return NextResponse.json({ error: "Merchants only" }, { status: 403 });
  }

  const vendor = await prisma.vendor.findUnique({
    where: { userId: identity.userId },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      products: { orderBy: { name: "asc" } },
      _count: { select: { products: true } },
    },
  });

  if (!vendor) {
    return NextResponse.json(
      { error: "Complete merchant onboarding first", onboarded: false },
      { status: 404 },
    );
  }

  // Marketplace demand signal: recent grocery/delivery bookings
  const recentDemand = await prisma.booking.findMany({
    where: {
      type: { in: ["GROCERY", "DELIVERY"] },
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      type: true,
      status: true,
      total: true,
      paymentStatus: true,
      createdAt: true,
      pickup: true,
      dropoff: true,
    },
  });

  return NextResponse.json({
    vendor,
    onboarded: true,
    recentDemand,
  });
}

export async function PATCH(req: Request) {
  const identity = await resolveIdentity(req);
  if (!identity) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!requireRole(identity, ["VENDOR"])) {
    return NextResponse.json({ error: "Merchants only" }, { status: 403 });
  }

  let body: { businessName?: string; services?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const vendor = await prisma.vendor.update({
      where: { userId: identity.userId },
      data: {
        ...(body.businessName
          ? { businessName: body.businessName.trim() }
          : {}),
        ...(body.services
          ? {
              services: body.services as (
                | "GROCERY"
                | "DELIVERY"
                | "RIDE"
                | "OTHER"
              )[],
            }
          : {}),
      },
    });
    return NextResponse.json({ vendor });
  } catch (err) {
    return NextResponse.json(
      { error: getErrorMessage(err) },
      { status: 500 },
    );
  }
}
