/** Client-safe Mapbox config helpers */

export function getMapboxToken(): string | undefined {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  return token || undefined;
}

export function isMapboxConfigured(): boolean {
  const token = getMapboxToken();
  return Boolean(token && token.startsWith("pk."));
}

