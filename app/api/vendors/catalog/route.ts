import { prisma } from "@/lib/prisma";
import { storefrontBrandName } from "@/lib/storefront-identity";
import { merchantArtwork } from "@/lib/merchant-artwork";
import { jsonError, jsonOk } from "@/lib/api";
import { isServiceType, type ServiceType } from "@/lib/service-types";
import { enforce } from "@/lib/rate-limit";
import { estimateRoadKm } from "@/lib/ride/geo";
import { pilotConfig } from "@/lib/pilot-config";
import { pilotMerchantVisible, pilotMerchantScopeEnabled, pilotMerchantWhere } from "@/lib/pilot-merchant-scope";
import { evaluateMerchantOperatingPolicy, type MerchantOperatingEvaluation } from "@/lib/merchant-operating-policy";
import { merchantActiveOrderWhere, merchantOperatingPolicyRequired } from "@/lib/merchant-operating-store";
import { evaluateServiceIntake } from "@/lib/service-intake-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Pickup = { lat?: unknown; lng?: unknown; city?: unknown };
/** Public current facts only: no policy, order counts or private audit details. */
export type PublicMerchantOperating = {
  status: "OPEN" | "PAUSED" | "CLOSED" | "AT_CAPACITY" | "UNKNOWN";
  reason: string;
  checkedAt: string;
  canRequestNewOrder: boolean;
};
/** Public intake facts only. OPEN permits quote review, not service approval. */
export type PublicMerchantServiceIntake = {
  checkedAt: string;
  delivery: "OPEN" | "PAUSED" | "UNKNOWN";
  collection: "OPEN" | "PAUSED" | "UNKNOWN";
};
const noStore = { "Cache-Control": "no-store, max-age=0" };
function publicOperating(evaluation: MerchantOperatingEvaluation | null, checkedAt: string, proposalOnly: boolean): PublicMerchantOperating {
  if (proposalOnly) return { status: "UNKNOWN", reason: "This is a pilot catalogue. Merchant participation, prices and availability need confirmation.", checkedAt, canRequestNewOrder: false };
  if (!evaluation) return { status: "UNKNOWN", reason: "Ordering availability could not be checked. You can still browse; please check again before starting a new order.", checkedAt, canRequestNewOrder: false };
  const status = ["OPEN", "PAUSED", "CLOSED", "AT_CAPACITY"].includes(evaluation.status) ? evaluation.status as PublicMerchantOperating["status"] : "UNKNOWN";
  const reasons: Record<PublicMerchantOperating["status"], string> = {
    OPEN: "Taking new order requests. Stock, prices and eligibility are checked again when you review your order.",
    PAUSED: "This store has paused new orders. Please check again later.",
    CLOSED: "This store is outside its ordering hours. Please check again when it opens.",
    AT_CAPACITY: "This store is busy and cannot take another new order right now. Please check again later.",
    UNKNOWN: evaluation.canAcceptNewOrders ? "Opening hours and order limits are unverified. You can prepare a basket; availability is checked again when you review." : "Ordering availability needs confirmation. You can still browse while the store is checked.",
  };
  return { status, reason: reasons[status], checkedAt, canRequestNewOrder: evaluation.canAcceptNewOrders };
}

/** A pickup point usable for distance, or null when the merchant has none. */
function pickupOf(address: unknown): { lat: number; lng: number } | null {
  if (!address || typeof address !== "object") return null;
  const { lat, lng } = address as Pickup;
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)
    ? { lat, lng }
    : null;
}

/** The shopper's position from the query, or null when absent or not a real coordinate. */
function shopperOf(url: URL): { lat: number; lng: number } | null {
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  if (!url.searchParams.has("lat") || !url.searchParams.has("lng")) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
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
  const shopper = shopperOf(url);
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

    const visibleRows = rows.filter(v => pilotMerchantVisible(v.id) && (!merchantId || v.id === merchantId));
    const operatingIds = visibleRows.filter(v => !v.proposalOnly).map(v => v.id);
    let activeOrders: Map<string, number> | null = new Map();
    if (operatingIds.length) {
      try {
        // One aggregate over the complete nonterminal cohort, never sampled
        // recent bookings. At most sixty approved visible merchant groups.
        const counts = await prisma.booking.groupBy({
          by: ["vendorId"],
          where: { ...merchantActiveOrderWhere(operatingIds[0]), vendorId: { in: operatingIds } },
          _count: { _all: true },
        });
        activeOrders = new Map(counts.flatMap(row => row.vendorId ? [[row.vendorId, row._count._all] as const] : []));
      } catch { activeOrders = null; }
    }
    const checked = new Date();
    const checkedAt = checked.toISOString();
    const serviceIntake: PublicMerchantServiceIntake = { checkedAt, delivery: "UNKNOWN", collection: "UNKNOWN" };
    try {
      // One bounded projection for this entire catalogue, never a per-store
      // query. Operator reasons, decisions and identities stay server-private.
      const intakeRows = await prisma.serviceIntakeControl.findMany({
        where: { scope: { in: ["GLOBAL", "MERCHANT_DELIVERY", "MERCHANT_COLLECTION"] } },
        select: { scope: true, accepting: true, revision: true },
      });
      for (const [fulfillment, scope] of [["delivery", "MERCHANT_DELIVERY"], ["collection", "MERCHANT_COLLECTION"]] as const) {
        const evaluation = evaluateServiceIntake([scope], intakeRows);
        serviceIntake[fulfillment] = evaluation.status === "UNAVAILABLE" ? "UNKNOWN" : evaluation.status;
      }
    } catch { /* Browsing survives unavailable intake state; new requests do not. */ }
    let policyRequired: boolean | null = null;
    try { policyRequired = merchantOperatingPolicyRequired(); } catch { /* Misconfiguration cannot assert a store is open. Browsing remains available. */ }

    const merchants = visibleRows.map((v) => {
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
        operating: publicOperating(v.proposalOnly || !activeOrders || policyRequired === null ? null : evaluateMerchantOperatingPolicy({
          acceptingOrders: v.acceptingOrders, policy: v.operatingPolicy, activeOrders: activeOrders.get(v.id) ?? 0,
          policyRequired, now: checked,
        }), checkedAt, v.proposalOnly),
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
      serviceIntake,
      count: listed.length,
      merchants: listed,
    }, { headers: noStore });
  } catch {
    // Public discovery must never reflect database/migration failures or their
    // connection details, even when an exception resembles human-facing prose.
    const response = jsonError("Catalogue unavailable. Please try again later.", 503);
    response.headers.set("Cache-Control", noStore["Cache-Control"]);
    return response;
  }
}

