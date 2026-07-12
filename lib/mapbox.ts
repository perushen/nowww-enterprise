/** Client-safe Mapbox config helpers */

export function getMapboxToken(): string | undefined {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  return token || undefined;
}

export function isMapboxConfigured(): boolean {
  const token = getMapboxToken();
  return Boolean(token && token.startsWith("pk."));
}

/** Default Durban metro focus for SA super-app */
export const MAP_DEFAULTS = {
  center: { lng: 31.0218, lat: -29.8587 } as const,
  zoom: 12,
  style: "mapbox://styles/mapbox/dark-v11",
  /** Rough coords used when geocoding is unavailable */
  places: {
    umhlanga: { lng: 31.065, lat: -29.725, label: "Umhlanga Rocks" },
    airport: {
      lng: 31.1195,
      lat: -29.6144,
      label: "King Shaka International Airport",
    },
    cbd: { lng: 31.0218, lat: -29.8587, label: "Durban CBD" },
    gateway: { lng: 31.048, lat: -29.7255, label: "Gateway Theatre of Shopping" },
    ushaka: { lng: 31.0455, lat: -29.8675, label: "uShaka Marine World" },
  },
} as const;
