import { getMapboxToken } from "@/lib/mapbox";

/**
 * Turning typed words into a place, and a place into words, on the server.
 *
 * For channels with no map, like WhatsApp, where somebody may type "Musgrave
 * Centre, Durban" rather than share a pin. The result is always shown back to
 * them to confirm; a guess is never used silently. South Africa only.
 */

const TIMEOUT_MS = 6_000;

type Place = { address: string; lat: number; lng: number };

async function mapbox(path: string, params: Record<string, string>): Promise<{ features?: Array<{ place_name?: unknown; center?: unknown }> } | null> {
  const token = getMapboxToken();
  if (!token) return null;
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${path}.json`);
  url.searchParams.set("access_token", token);
  url.searchParams.set("country", "za");
  url.searchParams.set("limit", "1");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function first(data: Awaited<ReturnType<typeof mapbox>>): Place | null {
  const f = data?.features?.[0];
  const center = Array.isArray(f?.center) ? f!.center as unknown[] : [];
  const [lng, lat] = center.map(Number);
  if (typeof f?.place_name !== "string" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address: f.place_name, lat, lng };
}

export async function findPlace(text: string): Promise<Place | null> {
  const query = text.trim().slice(0, 120);
  if (query.length < 3) return null;
  return first(await mapbox(encodeURIComponent(query), {}));
}

export async function nameOfPlace(lat: number, lng: number): Promise<string | null> {
  return first(await mapbox(`${lng},${lat}`, {}))?.address ?? null;
}
