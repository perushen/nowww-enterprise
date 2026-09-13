import { prisma } from "@/lib/prisma";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { isServiceType, type ServiceType } from "@/lib/service-types";
import { enforce } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public merchant catalogue by vertical.
 * GET /api/vendors/catalog?service=LIQUOR
 */
export async function GET(req: Request) {
  // Anonymous, so counted by forwarded address. That is spoofable, which is why
  // this policy is the loosest here and nothing sensitive depends on it.
  const limited = enforce(req, "publicRead");
  if (limited) return limited;

  const url = new URL(req.url);
  const serviceRaw = (url.searchParams.get("service") || "").toUpperCase();
  // One merchant's own storefront needs its whole shelf, not the six-item
  // preview the browse list shows. Bounded, and only for a single merchant.
  const merchantId = url.searchParams.get("merchant")?.trim().slice(0, 100) || null;
  const take = Math.min(
    60,
    Math.max(1, Number(url.searchParams.get("take") || 40)),
  );

  try {
    if (serviceRaw && !isServiceType(serviceRaw)) {
      return jsonError("Invalid service type", 400);
    }

    const service = (serviceRaw || null) as ServiceType | null;

    const rows = await prisma.vendor.findMany({
      where: {
        approvalStatus: "APPROVED",
        ...(merchantId ? { id: merchantId } : {}),
        ...(service ? { services: { has: service } } : {}),
        products: { some: { available: true } },
      },
      take,
      // Featured merchants lead, then alphabetical so the rest is stable.
      orderBy: [{ featured: "desc" }, { businessName: "asc" }],
      include: {
        user: { select: { name: true, address: true } },
        products: {
          where: { available: true },
          take: merchantId ? 300 : 40,
          orderBy: { name: "asc" },
          select: { id: true, name: true, price: true, category: true, servedHot: true, priceConfirmed: true, description: true, imageUrl: true, aisle: true },
        },
        _count: { select: { products: { where: { available: true } } } },
      },
    });

    const merchants = rows.map((v) => {
      const address =
        v.user.address &&
        typeof v.user.address === "object" &&
        v.user.address !== null
          ? (v.user.address as { city?: string })
          : {};
      return {
        id: v.id,
        businessName: v.businessName,
        services: v.services,
        // A shopper must be able to see that this business has not agreed to
        // supply anything before they look at its prices, not after.
        proposalOnly: v.proposalOnly,
        featured: v.featured,
        logoUrl: v.logoUrl,
        logoOnDark: v.logoOnDark,
        productCount: v._count.products,
        products: v.products,
        city: address.city || null,
        ownerName: v.user.name,
      };
    });

    return jsonOk({
      service,
      count: merchants.length,
      merchants,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Catalogue unavailable"), 500);
  }
}
