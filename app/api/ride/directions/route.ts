import { getErrorMessage, jsonError, jsonOk } from "@/lib/api";
import { estimateDurationMin, estimateRoadKm } from "@/lib/ride/geo";
import { getMapboxToken } from "@/lib/mapbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Non-bookable route preview between two points.
 *
 * This is a planning aid retained for older consumers. A fare that can be paid
 * comes from POST /api/transport/quote, which signs a customer-bound quote.
 * Nothing returned here creates a booking or fixes a price.
 */
export async function POST(req: Request) {
  let body: {
    pickup?: { lat?: number; lng?: number };
    dropoff?: { lat?: number; lng?: number };
  };
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON", 400);
  }

  const p = body.pickup;
  const d = body.dropoff;
  if (
    !p ||
    !d ||
    !Number.isFinite(p.lat) ||
    !Number.isFinite(p.lng) ||
    !Number.isFinite(d.lat) ||
    !Number.isFinite(d.lng)
  ) {
    return jsonError("pickup and dropoff lat/lng required", 400);
  }

  const pickup = { lat: p.lat!, lng: p.lng! };
  const dropoff = { lat: d.lat!, lng: d.lng! };
  const token = getMapboxToken();

  try {
    if (token?.startsWith("pk.")) {
      const url = new URL(
        `https://api.mapbox.com/directions/v5/mapbox/driving/${pickup.lng},${pickup.lat};${dropoff.lng},${dropoff.lat}`,
      );
      url.searchParams.set("geometries", "geojson");
      url.searchParams.set("overview", "full");
      url.searchParams.set("access_token", token);

      const res = await fetch(url.toString());
      if (res.ok) {
        const data = (await res.json()) as {
          routes?: Array<{
            distance: number;
            duration: number;
            geometry: { coordinates: [number, number][] };
          }>;
        };
        const route = data.routes?.[0];
        if (route) {
          return jsonOk({
            source: "mapbox",
            bookable: false,
            distanceKm: Math.round((route.distance / 1000) * 100) / 100,
            durationMin: Math.max(1, Math.round(route.duration / 60)),
            geometry: route.geometry,
          });
        }
      }
    }

    // No road route is available. Previously this returned an invented
    // three-point polyline that rendered as a road the vehicle would never
    // take. A straight-line distance is still useful, but the geometry is null
    // rather than fabricated.
    const distanceKm = estimateRoadKm(pickup, dropoff);
    const durationMin = estimateDurationMin(distanceKm);
    return jsonOk({
      source: "estimate",
      bookable: false,
      notice:
        "Straight-line estimate. No road route was available, so no route geometry is returned.",
      distanceKm,
      durationMin,
      geometry: null,
    });
  } catch (err) {
    return jsonError(getErrorMessage(err, "Directions failed"), 500);
  }
}
