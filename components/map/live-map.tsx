"use client";
import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { getMapboxToken } from "@/lib/mapbox";
import { useTheme } from "@/components/theme/theme-provider";
type Point = { lat?: number; lng?: number; address?: string };
type Props = { bookingId?: string | null; pickup?: Point; dropoff?: Point; routeCoords?: [number, number][]; className?: string; height?: number | string; compact?: boolean };
export function LiveMap({ bookingId, pickup, dropoff, routeCoords, className = "", height = 320, compact = false }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  const [status, setStatus] = useState("Location updates are not available yet.");
  const [mapFailed, setMapFailed] = useState(false);
  const token = getMapboxToken();
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng, dropoffLat = dropoff?.lat, dropoffLng = dropoff?.lng;
  const route = JSON.stringify(routeCoords || []);
  useEffect(() => {
    if (!token?.startsWith("pk.") || !container.current) return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const pins: mapboxgl.Marker[] = [];
    let driverPins: mapboxgl.Marker[] = [];
    const valid = (lat: unknown, lng: unknown): boolean => typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    const hasPickup = valid(pickupLat, pickupLng);
    let map: mapboxgl.Map;
    try {
      if (!mapboxgl.supported()) throw new Error("WebGL unavailable");
      map = new mapboxgl.Map({ container: container.current, accessToken: token, style: `mapbox://styles/mapbox/${resolved === "dark" ? "dark" : "light"}-v11`, center: hasPickup ? [pickupLng!, pickupLat!] : [25, -29], zoom: hasPickup ? 12 : 4, attributionControl: true });
    } catch {
      const fallback = setTimeout(() => setMapFailed(true), 0);
      return () => clearTimeout(fallback);
    }
    if (!compact) map.addControl(new mapboxgl.NavigationControl({ showCompass: false }));
    map.on("error", () => { if (!cancelled) { setMapFailed(true); setStatus("The map is unavailable. Use the written order updates below."); } });
    map.on("load", () => {
      const bounds = new mapboxgl.LngLatBounds();
      for (const [lat, lng, label, color] of [[pickupLat, pickupLng, "Pickup", "#53876b"], [dropoffLat, dropoffLng, "Destination", "#6482ad"]] as const) {
        if (valid(lat, lng)) { pins.push(new mapboxgl.Marker({ color }).setLngLat([lng!, lat!]).setPopup(new mapboxgl.Popup().setText(label)).addTo(map)); bounds.extend([lng!, lat!]); }
      }
      const coords = JSON.parse(route) as [number, number][];
      if (coords.length > 1) { map.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } } }); map.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#53876b", "line-width": 4 } }); coords.forEach(c => bounds.extend(c)); }
      if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 55, maxZoom: 14, duration: 0 });
      if (!bookingId) { setStatus("Route preview. A General has not been assigned."); return; }
      async function update() {
        try {
          const response = await fetch(`/api/drivers/live?bookingId=${encodeURIComponent(bookingId!)}`, { cache: "no-store" });
          if (!response.ok) throw new Error("Location unavailable");
          const data = await response.json();
          if (cancelled) return;
          driverPins.forEach(p => p.remove()); driverPins = [];
          for (const d of data.drivers || []) if (valid(d.currentLat, d.currentLng)) driverPins.push(new mapboxgl.Marker({ color: "#ad8246" }).setLngLat([d.currentLng, d.currentLat]).setPopup(new mapboxgl.Popup().setText("General location")).addTo(map));
          // A reused estimate is labelled rather than presented as current.
          const eta = data.etaMin==null ? "" : data.etaFresh===false ? " Estimated arrival in "+data.etaMin+" min, calculated "+(data.etaAgeSeconds??0)+"s ago; routing is currently unavailable." : " Estimated arrival in "+data.etaMin+" min.";
          setStatus(driverPins.length ? (data.freshness==="fresh" ? "GPS updated "+(data.ageSeconds??0)+"s ago."+eta : "Location is "+(data.freshness||"unverified")+". Last update "+(data.ageSeconds??"unknown")+"s ago; waiting for the driver device.") : "No General location is available for this request.");
        } catch { if (!cancelled) { driverPins.forEach(p => p.remove()); driverPins = []; setStatus("Location updates are unavailable. Check the order status below."); } }
      }
      void update(); timer = setInterval(() => void update(), 10000);
    });
    return () => { cancelled = true; clearInterval(timer); [...pins, ...driverPins].forEach(p => p.remove()); map.remove(); };
  }, [token, resolved, compact, bookingId, pickupLat, pickupLng, dropoffLat, dropoffLng, route]);
  if (!token?.startsWith("pk.")) return <div className={`card-surface flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`} style={{ height }}><p className="font-medium">Map unavailable</p><p className="max-w-sm text-sm text-muted">You can still review written addresses and order updates. No live location is being shown.</p></div>;
  return <div className={`overflow-hidden rounded-2xl border border-border bg-surface ${className}`}><div ref={container} style={{ height: mapFailed ? 0 : height, width: "100%" }} aria-label="Route and last reported location map" /><div className="px-4 py-3" role="status">{mapFailed && <><p className="font-medium">Map unavailable</p><p className="text-sm text-muted">Continue using the address fields and written updates.</p><p className="text-sm">Pickup: {pickup?.address || "Choose a pickup address"}</p><p className="text-sm">Destination: {dropoff?.address || "Choose a destination"}</p></>}<p className="text-xs text-muted">{status}</p></div></div>;
}
