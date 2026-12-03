import { resolveIdentity } from "@/lib/auth/identity";
import { jsonError, jsonOk } from "@/lib/api";
import { getMapboxToken } from "@/lib/mapbox";
import { enforceShared } from "@/lib/rate-limit-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Typed search needs no device location permission; a result is not a fare. */
export async function GET(req: Request) {
  const actor = await resolveIdentity(req);
  if (!actor) return jsonError("Sign in to search for a pickup or destination.", 401);
  const query = new URL(req.url).searchParams.get("query")?.trim() ?? "";
  if (query.length < 3 || query.length > 200 || /[\u0000-\u001f\u007f]/.test(query)) {
    return jsonError("Enter an address or landmark from 3 to 200 characters.", 400);
  }
  const limited = await enforceShared(req, "routing", actor.userId, "Wait a moment before searching again.");
  if (limited) return limited;
  const token = getMapboxToken();
  if (!token) return jsonError("Address search is unavailable. No location or booking has been selected.", 503);
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`);
  url.searchParams.set("access_token", token);
  url.searchParams.set("country", "za");
  url.searchParams.set("limit", "5");
  url.searchParams.set("autocomplete", "true");
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) return jsonError("Address search is temporarily unavailable. Please retry.", 503);
    const data: unknown = await response.json();
    const features = data && typeof data === "object" && "features" in data ? (data as { features: unknown }).features : null;
    if (!Array.isArray(features)) return jsonError("Address search returned no usable answer. Please retry.", 503);
    const places = features.slice(0, 5).flatMap(feature => {
      if (!feature || typeof feature !== "object") return [];
      const f = feature as { id?: unknown; place_name?: unknown; center?: unknown };
      if (typeof f.id !== "string" || typeof f.place_name !== "string" || !Array.isArray(f.center)) return [];
      const [lng, lat] = f.center;
      if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90 || typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return [];
      return [{ id: f.id.slice(0, 200), address: f.place_name.slice(0, 200), lat, lng }];
    });
    return jsonOk({ places });
  } catch {
    return jsonError("Address search is temporarily unavailable. Please retry.", 503);
  }
}
