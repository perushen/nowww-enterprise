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

  let body: { businessName?: string; services?: string[]; pickup?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    if(body.pickup){
      const {validPlace}=await import("@/lib/transport");
      if(!validPlace(body.pickup))return NextResponse.json({error:"Select a valid merchant pickup address"},{status:400});
      await prisma.user.update({where:{id:identity.userId},data:{address:body.pickup}});
    }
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
                | "PHARMACY"
                | "LIQUOR"
                | "CANNABIS"
                | "FASHION"
                | "BEAUTY"
                | "HOTEL"
                | "FLIGHT"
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
