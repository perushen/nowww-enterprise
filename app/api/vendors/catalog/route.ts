import { prisma } from "@/lib/prisma";
import { storefrontBrandName } from "@/lib/storefront-identity";
import { merchantArtwork } from "@/lib/merchant-artwork";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { isServiceType, type ServiceType } from "@/lib/service-types";
import { enforce } from "@/lib/rate-limit";
import { estimateRoadKm } from "@/lib/ride/geo";
import { pilotConfig } from "@/lib/pilot-config";
import { pilotMerchantVisible, pilotMerchantScopeEnabled, pilotMerchantWhere } from "@/lib/pilot-merchant-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Pickup = { lat?: unknown; lng?: unknown; city?: unknown };

type Point = { lat: number; lng: number };

function validPoint(lat: unknown, lng: unknown): Point | null {
  if (typeof lat !== "number" || typeof lng !== "number" ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
      (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** A pickup point usable for a discovery estimate, not entrance verification. */
function pickupOf(address: unknown): Point | null {
  if (!address || typeof address !== "object" || Array.isArray(address)) return null;
  const { lat, lng } = address as Pickup;
  return validPoint(lat, lng);
}

/** Missing GPS is valid for broad browsing; a supplied but invalid or
 * ambiguous location must not become a different coordinate or a broad search. */
function shopperOf(url: URL): { kind: "absent" | "invalid" } | { kind: "located"; point: Point } {
  const lat = url.searchParams.getAll("lat");
  const lng = url.searchParams.getAll("lng");
  if (!lat.length && !lng.length) return { kind: "absent" };
  const decimal = /^-?\d+(?:\.\d+)?$/;
  if (lat.length !== 1 || lng.length !== 1 || !decimal.test(lat[0]) || !decimal.test(lng[0])) {
    return { kind: "invalid" };
  }
  const point = validPoint(Number(lat[0]), Number(lng[0]));
  return point ? { kind: "located", point } : { kind: "invalid" };
}

/**
 * Public merchant catalogue by vertical.
 * GET /api/vendors/catalog?service=GROCERY&lat=-30.2&lng=30.8
 *
 * Given the shopper's position, listings are filtered by estimated road distance
 * from the merchant's pickup point within the pilot's maximum trip. This is a
 * discovery estimate, not confirmed delivery availability: real routing, service
 * area checks and a General's availability are resolved by the order flow.
 * A merchant with no pickup point cannot be estimated for delivery.
 *
 * Without a position every approved merchant is returned, marked unlocated, so
 * browsing still works for someone who declines to share where they are.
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
  // Explore searches every shelf at once, so it asks for whole shelves too.
  // Bounded by the same per-merchant limit as a single storefront.
  const fullShelves = url.searchParams.get("shelf") === "full";
  const location = shopperOf(url);
  if (location.kind === "invalid") return jsonError("Invalid location. Set your location again or browse without it.", 400);
  const shopper = location.kind === "located" ? location.point : null;
  const take = Math.min(60, Math.max(1, Number(url.searchParams.get("take") || 40)));

  try {
    if (serviceRaw && !isServiceType(serviceRaw)) {
      return jsonError("Invalid service type", 400);
    }

    const service = (serviceRaw || null) as ServiceType | null;
    const maxTripKm = pilotConfig().maxTripKm;

    const rows = await prisma.vendor.findMany({
      where: {
        approvalStatus: "APPROVED",
        ...(pilotMerchantScopeEnabled() ? { AND: [pilotMerchantWhere()] } : {}),
        ...(merchantId ? { id: merchantId } : {}),
        ...(service ? { services: { has: service } } : {}),
        products: { some: { available: true } },
      },
      take,
      // Featured merchants lead, then alphabetical so the rest is stable.
      orderBy: [{ featured: "desc" }, { businessName: "asc" }],
      include: {
        // The address for the town and the distance only. Not the owner's name:
        // this list is public, and a store is shown by its business name.
        user: { select: { address: true } },
        products: {
          where: { available: true },
          take: merchantId || fullShelves ? 300 : 40,
          orderBy: { name: "asc" },
          select: { id: true, name: true, price: true, category: true, servedHot: true, priceConfirmed: true, description: true, imageUrl: true, aisle: true },
        },
        _count: { select: { products: { where: { available: true } } } },
      },
    });

    const merchants = rows.filter((v) => pilotMerchantVisible(v.id) && (!merchantId || v.id === merchantId)).map((v) => {
      const artwork = merchantArtwork(v.id);
      const brandName = storefrontBrandName(v.id, v.proposalOnly);
      const address = v.user.address && typeof v.user.address === "object" ? (v.user.address as Pickup) : {};
      // A brand catalogue must never inherit the original pilot branch’s distance.
      const pickup = brandName ? null : pickupOf(v.user.address);
      const estimatedRoadKm = shopper && pickup ? estimateRoadKm(shopper, pickup) : null;
      const distanceKm = estimatedRoadKm !== null ? Math.round(estimatedRoadKm * 10) / 10 : null;
      return {
        id: v.id,
        businessName: brandName ?? v.businessName,
        services: v.services,
        // A shopper must be able to see that this business has not agreed to
        // supply anything before they look at its prices, not after.
        proposalOnly: v.proposalOnly,
        featured: v.featured,
        logoUrl: v.logoUrl || artwork?.logoUrl || null,
        logoOnDark: v.logoUrl ? v.logoOnDark : artwork?.logoOnDark ?? false,
        productCount: v._count.products,
        products: v.products.map(product => ({ ...product, imageUrl: product.imageUrl || artwork?.placeholderUrl || null })),
        city: !brandName && typeof address.city === "string" ? address.city : null,
        branchSelectionRequired: Boolean(brandName),
        distanceKm,
        // Retained for existing clients; this means estimated coverage only.
        deliversToYou: estimatedRoadKm !== null ? estimatedRoadKm <= maxTripKm : null,
        distanceIsEstimate: true,
      };
    });

    // A single storefront is always returned, so a shared link still opens and
    // can show its estimated coverage. Lists apply the same estimate filter.
    const listed =
      shopper && !merchantId
        ? merchants
            .filter((m) => m.deliversToYou || m.proposalOnly)
            .sort((a, b) => Number(b.featured) - Number(a.featured) || (a.distanceKm ?? 0) - (b.distanceKm ?? 0))
        : merchants;

    return jsonOk({
      service,
      located: Boolean(shopper),
      maxTripKm,
      coverageBasis: "estimated-road-distance",
      coverageNotice: "Delivery availability and the real route are checked when you review your order.",
      count: listed.length,
      merchants: listed,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Catalogue unavailable"), 500);
  }
}

