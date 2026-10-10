import { NextResponse } from "next/server";
import { notifyOperators } from "@/lib/notifications";
import { getErrorMessage } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { resolveIdentity, requireRole } from "@/lib/auth/identity";
import { validateMerchantProfile } from "@/lib/merchant-validation";
import { REGULATED_SERVICES, type ServiceType } from "@/lib/service-types";
import { Prisma } from "@prisma/client";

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

  // Tenant ownership is the boundary. An existing order must remain visible
  // even if the merchant later changes services or it takes over a week to resolve.
  const weekWhere = { vendorId: vendor.id, createdAt: { gte: new Date(Date.now() - 7 * 86400000) } };
  const select = {
    id: true, type: true, status: true, total: true, paymentStatus: true,
    // No drop-off: where the customer lives is the General's to know, not the
    // store's. Of the agent log, only what was ordered leaves (below).
    createdAt: true, pickup: true, aiAgentLog: true,
    merchantStatus: true, fulfillment: true, pickupCode: true, pickupVerified: true,
  } as const;
  const [activeDemand, recent, weekDemand, paid] = await Promise.all([
    prisma.booking.findMany({
      where: { vendorId: vendor.id, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      orderBy: { createdAt: "asc" }, take: 100, select,
    }),
    prisma.booking.findMany({ where: weekWhere, orderBy: { createdAt: "desc" }, take: 30, select }),
    prisma.booking.count({ where: weekWhere }),
    prisma.booking.aggregate({ where: { ...weekWhere, paymentStatus: "PAID" }, _sum: { total: true } }),
  ]);
  const recentDemand = [...new Map([...activeDemand, ...recent].map(order => [order.id, order])).values()]
    .map(({ aiAgentLog, pickupCode, pickupVerified, ...order }) => {
      const log = aiAgentLog && typeof aiAgentLog === "object" && !Array.isArray(aiAgentLog) ? (aiAgentLog as { fulfillment?: unknown; items?: unknown }) : {};
      const items = Array.isArray(log.items)
        ? log.items.map((i) => ({ name: String((i as { name?: unknown }).name ?? ""), quantity: Number((i as { quantity?: unknown }).quantity ?? 0) }))
        : undefined;
      // The pickup code is the store's to hand to the General while the order
      // waits at the counter. Once it has been collected, or the order is over,
      // a list of every past code serves nobody and is one more thing to leak.
      const codeLive = order.fulfillment === "delivery" && !pickupVerified &&
        !["COMPLETED", "CANCELLED"].includes(order.status);
      // The route to the customer's door and the payment session were in here too.
      return { ...order, pickupCode: codeLive ? pickupCode : null, aiAgentLog: { fulfillment: typeof log.fulfillment === "string" ? log.fulfillment : undefined, items } };
    });

  return NextResponse.json({
    vendor,
    onboarded: true,
    recentDemand,
    metrics: {
      productCount: vendor._count.products,
      weekDemand,
      weekGmvPaid: paid._sum.total ?? 0,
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
  catch (e) { return NextResponse.json({ error: getErrorMessage(e, "Those store details could not be read. Check them and try again.") }, { status: 400 }); }
  try {
    let movedWhileLive = false;
    let addedRegulated: string[] = [];
    const vendor = await prisma.$transaction(async tx => {
      // Acquire the reciprocal lock before changing the address. A checkout
      // cannot authorise the old reviewed pin while this transaction moves it.
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vendor" WHERE "userId" = ${identity.userId} FOR UPDATE`);
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" = ${identity.userId} FOR UPDATE`);
      const current = await tx.vendor.findUnique({ where: { userId: identity.userId }, include: { user: { select: { address: true } } } });
      if (!current) throw Error("Complete merchant onboarding first");
      if (data.pickup) {
        const previous = current.user.address && typeof current.user.address === "object" && !Array.isArray(current.user.address) ? current.user.address : {};
        await tx.user.update({ where: { id: identity.userId }, data: { address: { ...previous, ...data.pickup } as Prisma.InputJsonObject } });
      }
      const prev = current.user.address as { lat?: unknown; lng?: unknown } | null;
      // A pickup point an operator confirmed at the door stops being confirmed
      // the moment it moves: drivers would otherwise trust a pin nobody checked.
      const moved = Boolean(data.pickup) && (prev?.lat !== data.pickup!.lat || prev?.lng !== data.pickup!.lng);
      movedWhileLive = moved && current.pickupVerified && !current.proposalOnly;
      // An approved store adding a licensed or age-gated service (liquor,
      // cannabis, pharmacy) goes back to an operator first: the product checks
      // trust vendor.services, so it could otherwise list those at once.
      addedRegulated = current.approvalStatus === "APPROVED"
        ? (data.services ?? []).filter((s) => REGULATED_SERVICES.includes(s as ServiceType) && !current.services.includes(s as ServiceType))
        : [];
      const reReview = addedRegulated.length ? {
        approvalStatus: "SUBMITTED" as const,
        approvalNote: `Re-review: the store added ${addedRegulated.join(", ").toLowerCase()}. Check the licence before approving.`,
        approvalUpdatedAt: new Date(),
        approvedById: null,
      } : {};
      return tx.vendor.update({ where: { userId: identity.userId }, data: { ...(data.businessName ? { businessName: data.businessName } : {}), ...(data.services ? { services: data.services } : {}), ...(moved ? { pickupVerified: false } : {}), ...reReview } });
    });
    // Delivery pauses until the moved pin is reviewed; collection remains
    // separate. Notify the operator who can verify the shop door. The store's
    // name only; the address stays in the console.
    if (movedWhileLive) {
      await notifyOperators({
        title: "A live store moved its pickup point",
        body: `${vendor.businessName} changed its pickup pin. Confirm it at the shop door: wire-pilot-accounts.mts --vendor ${vendor.id} --confirm-pickup`,
        type: "PICKUP_MOVED",
        data: { vendorId: vendor.id, href: "/admin/approvals" },
      }).catch(() => null);
    }
    if (addedRegulated.length) {
      await notifyOperators({
        title: "A live store added a licensed service",
        body: `${vendor.businessName} added ${addedRegulated.join(", ").toLowerCase()} and is back in Approvals until its licence is checked.`,
        type: "VENDOR_REREVIEW",
        data: { vendorId: vendor.id, href: "/admin/approvals" },
      }).catch(() => null);
    }
    return NextResponse.json({ vendor, ...(addedRegulated.length ? { notice: "Adding a licensed service sends your store back for a quick review. You can't take orders until an operator approves it." } : {}) });
  } catch { return NextResponse.json({ error: "Could not save store details. Complete onboarding and try again." }, { status: 409 }); }
}

