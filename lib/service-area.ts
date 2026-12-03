import { ValidationError } from "@/lib/validate";

type Coordinate = [number, number];
type Point = { lat: number; lng: number };
type Polygon = Coordinate[][];
const EPSILON = 1e-10;

const point = (value: unknown): Point | null => {
  const candidate = value as Partial<Point> | null;
  return candidate && typeof candidate.lat === "number" && Number.isFinite(candidate.lat) && Math.abs(candidate.lat) <= 90 && typeof candidate.lng === "number" && Number.isFinite(candidate.lng) && Math.abs(candidate.lng) <= 180 ? candidate as Point : null;
};

const cross = (a: Coordinate, b: Coordinate, c: Coordinate) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function onSegment(p: Coordinate, a: Coordinate, b: Coordinate) {
  return Math.abs(cross(a, b, p)) <= EPSILON && p[0] >= Math.min(a[0], b[0]) - EPSILON && p[0] <= Math.max(a[0], b[0]) + EPSILON && p[1] >= Math.min(a[1], b[1]) - EPSILON && p[1] <= Math.max(a[1], b[1]) + EPSILON;
}
function intersects(a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate) {
  const abC = cross(a, b, c), abD = cross(a, b, d), cdA = cross(c, d, a), cdB = cross(c, d, b);
  return (abC * abD < 0 && cdA * cdB < 0) || onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d);
}

/** -1 outside, 0 boundary, 1 inside. Boundaries are covered, including holes. */
function inRing(p: Coordinate, ring: Coordinate[]): -1 | 0 | 1 {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    if (onSegment(p, a, b)) return 0;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? 1 : -1;
}

function ringsIntersect(a: Coordinate[], b: Coordinate[]) {
  for (let i = 0; i < a.length - 1; i++) for (let j = 0; j < b.length - 1; j++) if (intersects(a[i], a[i + 1], b[j], b[j + 1])) return true;
  return false;
}

/**
 * A founder-supplied GeoJSON Polygon, not an inferred corridor or a map default.
 * The bounded parser refuses malformed, open, self-crossing, degenerate or
 * dateline-crossing rings and intersecting/nested holes. No geography is built in.
 */
function parsePolygon(raw: string | undefined): Polygon | null {
  if (!raw || raw.length > 100000) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || value.type !== "Polygon" || !Array.isArray(value.coordinates) || !value.coordinates.length || value.coordinates.length > 16) return null;
    let vertices = 0;
    const rings: Polygon = [];
    for (const source of value.coordinates) {
      if (!Array.isArray(source) || source.length < 4 || (vertices += source.length) > 1000) return null;
      if (source.some(c => !Array.isArray(c) || c.length !== 2 || typeof c[0] !== "number" || !Number.isFinite(c[0]) || Math.abs(c[0]) > 180 || typeof c[1] !== "number" || !Number.isFinite(c[1]) || Math.abs(c[1]) > 90)) return null;
      const ring = source as Coordinate[];
      if (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1]) return null;
      let area = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i], b = ring[i + 1];
        if (a[0] === b[0] && a[1] === b[1] || Math.abs(a[0] - b[0]) > 180) return null;
        area += a[0] * b[1] - b[0] * a[1];
        for (let j = i + 2; j < ring.length - 1; j++) {
          if (i === 0 && j === ring.length - 2) continue;
          if (intersects(a, b, ring[j], ring[j + 1])) return null;
        }
      }
      if (Math.abs(area) <= EPSILON) return null;
      rings.push(ring);
    }
    for (let i = 1; i < rings.length; i++) {
      if (inRing(rings[i][0], rings[0]) !== 1 || ringsIntersect(rings[i], rings[0])) return null;
      for (let j = 1; j < i; j++) if (ringsIntersect(rings[i], rings[j]) || inRing(rings[i][0], rings[j]) >= 0 || inRing(rings[j][0], rings[i]) >= 0) return null;
    }
    return rings;
  } catch { return null; }
}

let cachedSource: string | undefined;
let cachedPolygon: Polygon | null = null;
function configuredPolygon() {
  const raw = process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON;
  if (raw !== cachedSource) { cachedSource = raw; cachedPolygon = parsePolygon(raw); }
  return cachedPolygon;
}

/** Configuration is not operational proof. Only the explicit approval flag enables live coverage. */
export function transportServiceAreaStatus() {
  return { configured: Boolean(process.env.NOWWW_TRANSPORT_SERVICE_AREA_GEOJSON), approved: process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED === "true", valid: configuredPolygon() !== null };
}

export function withinTransportServiceArea(value: unknown, testMode: boolean): boolean {
  if (testMode === true) return true;
  if (process.env.NOWWW_TRANSPORT_SERVICE_AREA_APPROVED !== "true") return false;
  const polygon = configuredPolygon(), location = point(value);
  if (!polygon || !location) return false;
  const coordinate: Coordinate = [location.lng, location.lat];
  return inRing(coordinate, polygon[0]) >= 0 && polygon.slice(1).every(hole => inRing(coordinate, hole) !== 1);
}

export function assertTransportServiceArea(input: { pickup: unknown; dropoff: unknown; testMode: boolean; driver?: unknown }): void {
  if (input.testMode === true) return;
  const status = transportServiceAreaStatus();
  if (!status.approved || !status.valid) throw new ValidationError("Live transport is unavailable until NOWWW approves the service area.");
  if (!withinTransportServiceArea(input.pickup, false) || !withinTransportServiceArea(input.dropoff, false)) throw new ValidationError("Pickup and destination must both be inside the approved NOWWW service area.");
  if (input.driver !== undefined && !withinTransportServiceArea(input.driver, false)) throw new ValidationError("Your location is outside the approved NOWWW service area.");
}
