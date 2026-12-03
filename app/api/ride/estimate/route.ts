import { RouteDistanceError } from "@/lib/ride/tariffs";
import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { quoteAllProducts, quoteProduct } from "@/lib/ride/pricing";
import { enforce } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  pickup?: { lat?: number; lng?: number; address?: string };
  dropoff?: { lat?: number; lng?: number; address?: string };
  productId?: string;
};

function validCoord(c?: { lat?: number; lng?: number }) {
  return (
    c &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lng) &&
    Math.abs(c.lat!) <= 90 &&
    Math.abs(c.lng!) <= 180
  );
}

/** Planning estimates only. A payable fare comes from POST /api/transport/quote. */
const PLANNING_ONLY = {
  bookable: false,
  notice:
    "Planning estimate only. Request a signed fare from /api/transport/quote before payment.",
} as const;

function estimateError(error: unknown) {
  if (error instanceof RouteDistanceError) {
    return jsonError("This trip is outside the supported fare range.", 400);
  }
  return jsonError(getErrorMessage(error, "Estimate failed"), 500);
}

export async function POST(req: Request) {
  // Public and anonymous, so counted by forwarded address. Nothing here calls
  // a paid provider; the limit is against scraping the tariff table.
  const limited = enforce(req, "publicRead");
  if (limited) return limited;

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }
  // `null` and `[]` are valid JSON, so req.json() returns them without throwing
  // and the catch above never runs. Reaching a property on null is a TypeError,
  // which this route does not catch and Next turns into a bare 500.
  // tests/referral-route.mts exists because of exactly this bug on another route.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Send a JSON object.", 400);
  }

  if (!validCoord(body.pickup) || !validCoord(body.dropoff)) {
    return jsonError("pickup and dropoff lat/lng required", 400);
  }

  const pickup = { lat: body.pickup!.lat!, lng: body.pickup!.lng! };
  const dropoff = { lat: body.dropoff!.lat!, lng: body.dropoff!.lng! };

  try {
    if (body.productId) {
      const quote = quoteProduct(body.productId, pickup, dropoff);
      if (!quote) return jsonError("Unknown productId", 400);
      return jsonOk({
        ...PLANNING_ONLY,
        quote,
        metrics: {
          distanceKm: quote.distanceKm,
          tripMin: quote.tripMin,
          surgeMultiplier: quote.fare.surge > 0 ? undefined : 1,
        },
      });
    }

    const { metrics, quotes } = quoteAllProducts(pickup, dropoff);
    return jsonOk({
      ...PLANNING_ONLY,
      metrics,
      quotes: quotes.map((q) => ({
        productId: q.productId,
        name: q.product.name,
        shortName: q.product.shortName,
        description: q.product.description,
        capacity: q.product.capacity,
        badge: q.product.badge,
        fare: q.fare,
        fareLow: q.fareLow,
        fareHigh: q.fareHigh,
        etaPickupMin: q.etaPickupMin,
        tripMin: q.tripMin,
        distanceKm: q.distanceKm,
      })),
    });
  } catch (err) {
    return estimateError(err);
  }
}

export async function GET(req: Request) {
  // Public and anonymous, so counted by forwarded address. Nothing here calls
  // a paid provider; the limit is against scraping the tariff table.
  const limited = enforce(req, "publicRead");
  if (limited) return limited;

  const params = new URL(req.url).searchParams;
  function coordinate(name: string): number {
    const value = params.get(name)?.trim();
    return value ? Number(value) : NaN;
  }
  const pickup = { lat: coordinate("pickupLat"), lng: coordinate("pickupLng") };
  const dropoff = { lat: coordinate("dropoffLat"), lng: coordinate("dropoffLng") };
  if (!validCoord(pickup) || !validCoord(dropoff)) {
    return jsonError("Valid pickupLat, pickupLng, dropoffLat and dropoffLng required", 400);
  }

  try {
    const { metrics, quotes } = quoteAllProducts(pickup, dropoff);
    return jsonOk({ ...PLANNING_ONLY, metrics, quotes });
  } catch (error) {
    return estimateError(error);
  }
}
