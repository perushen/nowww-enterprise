/** Geo helpers for ride distance / ETA (no external deps) */

export type LatLng = { lat: number; lng: number };

const EARTH_KM = 6371;

/** Great-circle distance in km */
export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Road distance approximation: haversine × factor for city routing.
 * Mapbox Directions can replace this when available.
 */
export function estimateRoadKm(a: LatLng, b: LatLng): number {
  const straight = haversineKm(a, b);
  // Urban SA road factor
  const factor = straight < 3 ? 1.45 : straight < 15 ? 1.35 : 1.28;
  return Math.max(0.4, straight * factor);
}

/** Minutes at average city speed (km/h) with traffic buffer */
export function estimateDurationMin(
  roadKm: number,
  avgSpeedKmh = 28,
  trafficBuffer = 1.12,
): number {
  const raw = (roadKm / avgSpeedKmh) * 60 * trafficBuffer;
  return Math.max(3, Math.round(raw));
}

/** Pickup ETA from nearest driver (simulated) */
export function estimatePickupEtaMin(driverCount: number): number {
  if (driverCount <= 0) return 8;
  if (driverCount === 1) return 6;
  if (driverCount <= 3) return 4;
  return 2 + Math.floor(Math.random() * 2);
}
