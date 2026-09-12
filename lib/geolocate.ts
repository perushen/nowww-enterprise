import { getMapboxToken } from "@/lib/mapbox";

/**
 * Where the device says it is.
 *
 * Only ever called from a press. A page that demands location on load gets
 * refused by the browser and resented by the person using it, and we do not need
 * it until somebody is choosing an address.
 *
 * The coordinates returned are the device's own. Reverse geocoding only supplies
 * a readable label: the nearest match may be a street centroid a block away, and
 * quietly moving a delivery pin there would be worse than having no name for it.
 */

export type Located = {
  lat: number;
  lng: number;
  /** Metres. Large values mean a wifi or tower fix, not a door. */
  accuracy?: number;
  /** Reverse-geocoded label, or a plain coordinate string when none is found. */
  address: string;
  /** Best available town or suburb, for the browse-area setting. */
  area?: string;
};

export type LocateFailure = "unsupported" | "denied" | "timeout" | "unavailable";

export class LocateError extends Error {
  readonly reason: LocateFailure;
  constructor(reason: LocateFailure, message: string) {
    super(message);
    this.reason = reason;
  }
}

/** Written for a person to read, not a developer. */
export function locateMessage(reason: LocateFailure) {
  switch (reason) {
    case "denied":
      return "Location permission was declined. Type your address instead.";
    case "timeout":
      return "Locating timed out. Try again, or type your address.";
    case "unsupported":
      return "This device cannot share its location. Type your address instead.";
    default:
      return "Your location could not be read. Type your address instead.";
  }
}

/** How close the fix has to be before it is worth trusting as an address. */
export const COARSE_FIX_METRES = 200;

async function describe(lat: number, lng: number) {
  const token = getMapboxToken();
  if (!token) return {};
  try {
    const url = new URL("https://api.mapbox.com/geocoding/v5/mapbox.places/" + lng + "," + lat + ".json");
    url.searchParams.set("access_token", token);
    url.searchParams.set("limit", "1");
    url.searchParams.set("country", "za");
    const res = await fetch(url);
    if (!res.ok) return {};
    const data = await res.json();
    const feature = (Array.isArray(data.features) ? data.features : [])[0];
    if (!feature || typeof feature.place_name !== "string") return {};
    const context: Array<{ id?: string; text?: string }> = Array.isArray(feature.context) ? feature.context : [];
    const area = context.find((c) => typeof c.id === "string" && c.id.startsWith("place"))?.text;
    return { address: feature.place_name as string, area };
  } catch {
    // A missing label does not make the position less usable.
    return {};
  }
}

export async function locateDevice(): Promise<Located> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    throw new LocateError("unsupported", locateMessage("unsupported"));
  }

  let position: GeolocationPosition;
  try {
    position = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      }),
    );
  } catch (e) {
    const code = (e as GeolocationPositionError)?.code;
    const reason: LocateFailure = code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
    throw new LocateError(reason, locateMessage(reason));
  }

  const { latitude: lat, longitude: lng, accuracy } = position.coords;
  const described = await describe(lat, lng);

  return {
    lat,
    lng,
    accuracy,
    address: described.address ?? "Pinned location " + lat.toFixed(5) + ", " + lng.toFixed(5),
    area: described.area,
  };
}
