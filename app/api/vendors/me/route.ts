import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { validateMerchantProfile } from "@/lib/merchant-validation";
import type { Prisma } from "@prisma/client";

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
      user: { select: { name: true, email: true, phone: true, address:true } },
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

  // Demand for verticals this merchant serves (multi-vertical demand)
  const demandTypes =
    vendor.services.length > 0
      ? vendor.services
      : (["GROCERY", "DELIVERY"] as const);

  const recentDemand = await prisma.booking.findMany({
    where: {
      type: { in: [...demandTypes] },
      vendorId:vendor.id,
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      type: true,
      status: true,
      total: true,
      paymentStatus: true,
      createdAt: true,
      pickup: true,
      dropoff: true,
      aiAgentLog: true, merchantStatus:true, fulfillment:true, pickupCode:true,
    },
  });

  const productCount = vendor._count.products;
  const weekGmv = recentDemand
    .filter((d) => d.paymentStatus === "PAID")
    .reduce((s, d) => s + d.total, 0);

  return NextResponse.json({
    vendor,
    onboarded: true,
    recentDemand,
    metrics: {
      productCount,
      weekDemand: recentDemand.length,
      weekGmvPaid: weekGmv,
    },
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

  let data;
  try { data = validateMerchantProfile(await req.json()); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid store details" }, { status: 400 }); }
  try {
    const vendor = await prisma.$transaction(async tx => {
      const current = await tx.vendor.findUnique({ where: { userId: identity.userId }, include: { user: { select: { address: true } } } });
      if (!current) throw Error("Complete merchant onboarding first");
      if (data.pickup) {
        const previous = current.user.address && typeof current.user.address === "object" && !Array.isArray(current.user.address) ? current.user.address : {};
        await tx.user.update({ where: { id: identity.userId }, data: { address: { ...previous, ...data.pickup } as Prisma.InputJsonObject } });
      }
      return tx.vendor.update({ where: { userId: identity.userId }, data: { ...(data.businessName ? { businessName: data.businessName } : {}), ...(data.services ? { services: data.services } : {}) } });
    });
    return NextResponse.json({ vendor });
  } catch { return NextResponse.json({ error: "Could not save store details. Complete onboarding and try again." }, { status: 409 }); }
}
