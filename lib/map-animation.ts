/**
 * How the map moves, decided away from the map.
 *
 * Camera choices and pin movement are the part of `components/map/live-map.tsx`
 * that is worth checking, and the part that cannot be checked while it lives
 * inside a component that needs WebGL and a Mapbox token to exist at all. So the
 * decisions are here, as functions over plain numbers, and the component applies
 * what they return.
 */

export type LngLat = [number, number];

/** Milliseconds. Long enough to read as travel, short enough not to be waited on. */
export const CAMERA_MS = 900;
/** A GPS fix lands every ten seconds; the pin covers the gap in about one. */
export const GLIDE_MS = 900;
/** Below this, a single pin is approached rather than left at a country view. */
export const CLOSE_ZOOM = 13;

/**
 * Someone who has asked their system for less movement gets none.
 *
 * Read per call rather than cached, because the setting can change while the
 * page is open, and a camera already in flight is the one thing to avoid.
 */
export function stillness(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Cubic ease-out: quick to start, settles rather than stops. */
export function ease(t: number): number {
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return 1 - Math.pow(1 - clamped, 3);
}

export function interpolate(from: LngLat, to: LngLat, k: number): LngLat {
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
}

/** Two positions close enough that moving between them would not be seen. */
export function sameSpot(a: LngLat, b: LngLat): boolean {
  return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
}

export type Camera =
  | { kind: "none" }
  | { kind: "approach"; center: LngLat; zoom: number; duration: number }
  | { kind: "frame"; points: LngLat[]; padding: number; maxZoom: number; duration: number };

/**
 * Where to point the camera, given what is on the map.
 *
 * One pin is a place, so it is approached and the zoom only ever goes closer --
 * pulling back out from where the person has zoomed to is the behaviour that
 * feels like the map fighting them. Two or more, or a route, is a journey, so
 * the whole of it is framed.
 */
export function cameraFor(input: {
  pins: LngLat[];
  coords: LngLat[];
  currentZoom: number;
  compact?: boolean;
  still?: boolean;
}): Camera {
  const { pins, coords, currentZoom, compact = false } = input;
  const still = input.still ?? stillness();
  const duration = still ? 0 : CAMERA_MS;
  const points = [...pins, ...coords];
  if (!points.length) return { kind: "none" };
  if (pins.length === 1 && coords.length < 2) {
    return { kind: "approach", center: pins[0], zoom: Math.max(currentZoom, CLOSE_ZOOM), duration };
  }
  return { kind: "frame", points, padding: compact ? 30 : 55, maxZoom: 14, duration };
}
