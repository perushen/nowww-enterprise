export const GUIDE_STOPS = [
  { id:"noah", href:"/agent", name:"Ask Noah", detail:"Get help with an everyday task." },
  { id:"market", href:"/explore", name:"Browse local shops", detail:"Find food and groceries near you." },
  { id:"ride", href:"/ride", name:"Plan a ride", detail:"Choose your pickup and destination." },
] as const;
export type GuideStop = typeof GUIDE_STOPS[number]["id"];

export function guideStopForPath(path: string): GuideStop | null {
  if (path === "/agent") return "noah";
  if (path === "/ride") return "ride";
  if (path === "/explore" || path.startsWith("/explore/")) return "market";
  return null;
}

export function readGuideProgress(raw: string): GuideStop[] {
  const values = raw.split(",");
  return GUIDE_STOPS.map(stop => stop.id).filter(id => values.includes(id));
}

export function addGuideStop(raw: string, stop: GuideStop): string {
  return readGuideProgress(raw + "," + stop).join(",");
}

export function meterCount(value: number, max: number) {
  const total = Number.isFinite(max) ? Math.max(1,Math.floor(max)) : 1;
  const current = Number.isFinite(value) ? Math.max(0,Math.min(total,Math.floor(value))) : 0;
  return {current,total,percent:current/total*100};
}
