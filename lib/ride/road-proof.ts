import { haversineKm, type LatLng } from "@/lib/ride/geo";

/** Refuse to book a passenger fare if the router didn't actually connect the
 * requested pins. The allowance is for road snapping, not alternate pins. */
export function passengerRoadProof(
  route: { distanceKm: number; durationMin: number; geometry: unknown },
  pickup: LatLng, dropoff: LatLng,
) {
  const geometry = route.geometry as { type?: unknown; coordinates?: unknown } | null;
  const points = geometry?.coordinates;
  if (geometry?.type !== "LineString" || !Array.isArray(points) || points.length < 2 || points.length > 20_000 ||
      !Number.isFinite(route.distanceKm) || route.distanceKm <= 0 ||
      !Number.isFinite(route.durationMin) || route.durationMin <= 0 ||
      route.distanceKm + 0.05 < haversineKm(pickup, dropoff)) return false;
  if (!points.every(p => Array.isArray(p) && p.length === 2 &&
      typeof p[0] === "number" && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 &&
      typeof p[1] === "number" && Number.isFinite(p[1]) && Math.abs(p[1]) <= 90)) return false;
  const first = points[0], last = points.at(-1);
  const endpoints = [{ lng:first[0],lat:first[1] },{ lng:last[0],lat:last[1] }];
  return haversineKm(pickup,endpoints[0])<=0.25 && haversineKm(dropoff,endpoints[1])<=0.25 &&
    route.distanceKm + 0.05 >= haversineKm(endpoints[0],endpoints[1]);
}
