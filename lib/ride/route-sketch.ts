type Point = [number, number];

export const ROUTE_SKETCH_WIDTH = 320;
export const ROUTE_SKETCH_HEIGHT = 144;
const INSET = 18;

/** Project a measured road line into a diagram, not a map or a straight-line estimate. */
export function projectRoadSketch(coordinates: unknown) {
  if (!Array.isArray(coordinates) || coordinates.length < 2 || coordinates.length > 20_000) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const valid: Point[] = [];
  for (const pair of coordinates) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [lng, lat] = pair;
    if (typeof lng !== "number" || typeof lat !== "number" ||
        !Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
    valid.push([lng, lat]);
    minX = Math.min(minX, lng); maxX = Math.max(maxX, lng);
    minY = Math.min(minY, lat); maxY = Math.max(maxY, lat);
  }
  // This is a local road diagram. Don't draw a world-spanning line across the date line.
  if (maxX - minX > 180) return null;
  const midLat = (minY + maxY) / 2, midLng = (minX + maxX) / 2;
  const lngFactor = Math.max(0.01, Math.cos(midLat * Math.PI / 180));
  const spanX = (maxX - minX) * lngFactor, spanY = maxY - minY;
  if (spanX === 0 && spanY === 0) return null;
  const scale = Math.min(
    spanX ? (ROUTE_SKETCH_WIDTH - 2 * INSET) / spanX : Infinity,
    spanY ? (ROUTE_SKETCH_HEIGHT - 2 * INSET) / spanY : Infinity,
  );
  if (!Number.isFinite(scale)) return null;
  const project = ([lng, lat]: Point): Point => [
    Math.round((ROUTE_SKETCH_WIDTH / 2 + (lng - midLng) * lngFactor * scale) * 100) / 100,
    Math.round((ROUTE_SKETCH_HEIGHT / 2 - (lat - midLat) * scale) * 100) / 100,
  ];
  // Bound SVG payload without changing the endpoints or input coordinates.
  const stride = Math.max(1, Math.ceil((valid.length - 1) / 240));
  const last = valid.length - 1;
  const line = valid.filter((_, i) => i === last || i % stride === 0).map(project);
  return { line, start: project(valid[0]), end: project(valid[last]) };
}
