"use client";
import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { getMapboxToken } from "@/lib/mapbox";
import { apiFetch } from "@/lib/store";
import type { TrackingSnapshot, TrackingData } from "@/lib/ride/pickup-tracking";
import { useTheme } from "@/components/theme/theme-provider";
import { GLIDE_MS, cameraFor, ease, interpolate, sameSpot, stillness, type LngLat } from "@/lib/map-animation";

type Point = { lat?: number; lng?: number; address?: string };
/** `live` false means there is no General to follow (the request has ended, or is collected in store), so nothing is polled. */
type Props = { bookingId?: string | null; pickup?: Point; dropoff?: Point; routeCoords?: [number, number][]; className?: string; height?: number | string; compact?: boolean; live?: boolean; trackingSnapshot?: TrackingSnapshot | null };

const PICKUP = "#53876b", DROPOFF = "#6482ad", DRIVER = "#ad8246";

const valid = (lat: unknown, lng: unknown): boolean =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * The route and the last reported positions.
 *
 * The map is built once and then updated. It used to be torn down and rebuilt
 * whenever any prop changed — the effect depended on both coordinates and the
 * route, and its cleanup called `map.remove()` — so choosing a pickup address
 * destroyed the map, recreated it, and refetched every tile. On the ride form,
 * where a person sets two addresses and then quotes, that happened at least
 * three times before they saw a fare. The camera also moved with
 * `duration: 0`, so the view teleported instead of travelling, which reads as a
 * glitch rather than a movement.
 */
export function LiveMap({ bookingId, pickup, dropoff, routeCoords, className = "", height = 320, compact = false, live: following = true, trackingSnapshot }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const useSharedTracking=trackingSnapshot!==undefined;
  const readShared=useRef<((snapshot:TrackingSnapshot|null)=>void)|null>(null);
  const { resolved } = useTheme();
  /** Only what polling has learned. What the panel shows is derived below. */
  const [live, setLive] = useState("");
  const [mapFailed, setMapFailed] = useState(false);
  const [ready, setReady] = useState(false);

  const map = useRef<mapboxgl.Map | null>(null);
  /** Pickup and destination pins, kept so they can be moved rather than replaced. */
  const pins = useRef(new Map<string, mapboxgl.Marker>());
  /** One pin per driver id, with the frame id of any movement still in flight. */
  const drivers = useRef(new Map<string, { marker: mapboxgl.Marker; frame?: number }>());
  /** The latest route, so a style change can redraw it without a prop. */
  const line = useRef<[number, number][]>([]);

  const token = getMapboxToken();
  const pickupLat = pickup?.lat, pickupLng = pickup?.lng, dropoffLat = dropoff?.lat, dropoffLng = dropoff?.lng;
  const route = JSON.stringify(routeCoords || []);

  /** Built once. Theme, addresses and the route are all applied to it later. */
  useEffect(() => {
    if (!token?.startsWith("pk.") || !container.current) return;
    let created: mapboxgl.Map;
    try {
      if (!mapboxgl.supported()) throw new Error("WebGL unavailable");
      created = new mapboxgl.Map({
        container: container.current,
        accessToken: token,
        style: `mapbox://styles/mapbox/${resolvedStyle()}`,
        center: [25, -29],
        zoom: 4,
        attributionControl: true,
      });
    } catch {
      const fallback = setTimeout(() => setMapFailed(true), 0);
      return () => clearTimeout(fallback);
    }
    if (!compact) created.addControl(new mapboxgl.NavigationControl({ showCompass: false }));
    created.on("error", () => setMapFailed(true));
    created.on("load", () => { map.current = created; setReady(true); });
    // A style swap drops every source and layer the map held, so the route is
    // drawn again once the new one is in place.
    created.on("style.load", () => { if (map.current === created) drawRoute(created, line.current); });
    // Captured here rather than read in the cleanup. Their identity never
    // changes -- only their contents do -- but taking them now is what the rule
    // asks for and costs nothing.
    const placed = pins.current, following = drivers.current;
    return () => {
      setReady(false);
      map.current = null;
      for (const { frame } of following.values()) if (frame) cancelAnimationFrame(frame);
      following.clear();
      placed.forEach((p) => p.remove());
      placed.clear();
      created.remove();
    };
    // `resolved` is deliberately absent: a theme change is handled below by
    // restyling this map, not by building another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, compact]);

  function resolvedStyle() { return `${resolved === "dark" ? "dark" : "light"}-v11`; }

  /** Theme, without losing the camera, the pins or the route. */
  useEffect(() => {
    if (!ready || !map.current) return;
    map.current.setStyle(`mapbox://styles/mapbox/${resolvedStyle()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, resolved]);

  /** Addresses, route and the camera that follows them. */
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;

    const coords = JSON.parse(route) as [number, number][];
    line.current = coords;
    drawRoute(m, coords);

    const placed: LngLat[] = [];
    for (const [key, lat, lng, label, color] of [
      ["pickup", pickupLat, pickupLng, "Pickup", PICKUP],
      ["dropoff", dropoffLat, dropoffLng, "Destination", DROPOFF],
    ] as const) {
      const existing = pins.current.get(key);
      if (!valid(lat, lng)) { existing?.remove(); pins.current.delete(key); continue; }
      const at: LngLat = [lng!, lat!];
      placed.push(at);
      // Moved, not replaced: a new Marker element fades in from nothing and
      // loses the popup the person may have open.
      if (existing) existing.setLngLat(at);
      else pins.current.set(key, new mapboxgl.Marker({ color }).setLngLat(at).setPopup(new mapboxgl.Popup().setText(label)).addTo(m));
    }

    const camera = cameraFor({ pins: placed, coords, currentZoom: m.getZoom(), compact });
    if (camera.kind === "approach") {
      m.easeTo({ center: camera.center, zoom: camera.zoom, duration: camera.duration, essential: true });
    } else if (camera.kind === "frame") {
      const bounds = new mapboxgl.LngLatBounds();
      for (const point of camera.points) bounds.extend(point);
      m.fitBounds(bounds, { padding: camera.padding, maxZoom: camera.maxZoom, duration: camera.duration, essential: true });
    }
  }, [ready, pickupLat, pickupLng, dropoffLat, dropoffLng, route, compact]);

  /** Where the assigned General actually is, polled. */
  useEffect(() => {
    if (!ready || !map.current) return;
    if (!bookingId || !following) {
      for (const {marker,frame} of drivers.current.values()) { if(frame)cancelAnimationFrame(frame);marker.remove(); }
      drivers.current.clear();
      return;
    }

    let cancelled = false;
    /** When the device last reported, as of the last answer we had. */
    let lastFix: Date | null = null;
    function apply(snapshot:TrackingSnapshot|null) {
      if (cancelled || !map.current) return;
      if (!snapshot || snapshot.kind === "offline") {
        for (const { marker } of drivers.current.values()) marker.getElement().style.opacity = "0.45";
        const at = lastFix?.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });
        setLive(!snapshot ? "Refreshing location…" : drivers.current.size && at
          ? `No connection. Last reported location at ${at}.`
          : "No connection. Location updates will resume when you are back online.");
        return;
      }
      try {
        if (snapshot.kind !== "data") throw new Error("Location unavailable");
        const data=snapshot.data;
        if (cancelled || !map.current) return;

        const seen = new Set<string>();
        for (const d of data.drivers || []) {
          if (!valid(d.currentLat, d.currentLng)) continue;
          const key = String(d.id ?? `${d.currentLat},${d.currentLng}`);
          seen.add(key);
          const at: LngLat = [d.currentLng!, d.currentLat!];
          const held = drivers.current.get(key);
          if(held)held.marker.getElement().style.opacity=data.freshness==="fresh"?"1":"0.45";
          if (!held) {
            const marker=new mapboxgl.Marker({ color: DRIVER }).setLngLat(at).setPopup(new mapboxgl.Popup().setText("Last reported General location")).addTo(map.current);
            marker.getElement().style.opacity=data.freshness==="fresh"?"1":"0.45";
            drivers.current.set(key,{marker});
          } else {
            glide(held, at);
          }
        }
        // A driver that dropped off this booking should not leave a pin behind.
        for (const [key, held] of drivers.current) {
          if (seen.has(key)) continue;
          if (held.frame) cancelAnimationFrame(held.frame);
          held.marker.remove();
          drivers.current.delete(key);
        }

        lastFix = typeof data.ageSeconds==="number" && data.ageSeconds>=0 ? new Date(Date.now()-data.ageSeconds*1000) : null;

        // A reused estimate is labelled rather than presented as current.
        const eta = useSharedTracking || data.etaMin == null ? "" : data.etaFresh === false ? " Estimated arrival in " + data.etaMin + " min, calculated " + (data.etaAgeSeconds ?? 0) + "s ago; routing is currently unavailable." : " Estimated arrival in " + data.etaMin + " min.";
        setLive((data.simulated === true ? "Test tracking only. " : "") + (drivers.current.size ? (data.freshness === "fresh" ? "GPS updated " + (data.ageSeconds ?? 0) + "s ago." + eta : "Location is " + (data.freshness || "unverified") + ". Last update " + (data.ageSeconds ?? "unknown") + "s ago; waiting for the driver device.") : "No General location is available for this request."));
      } catch {
        if (cancelled) return;
        for (const { marker, frame } of drivers.current.values()) { if (frame) cancelAnimationFrame(frame); marker.remove(); }
        drivers.current.clear();
        setLive("Location updates are unavailable. Check the order status below.");
      }
    }
    if (useSharedTracking) {
      readShared.current=apply;
      return ()=>{cancelled=true;readShared.current=null;};
    }
    async function update(){
      let response:Response;
      try { response=await apiFetch(`/api/drivers/live?bookingId=${encodeURIComponent(bookingId!)}`,{cache:"no-store"}); }
      catch { apply({kind:"offline"});return; }
      try { apply(response.ok ? {kind:"data",data:await response.json() as TrackingData} : {kind:"unavailable"}); }
      catch { apply({kind:"unavailable"}); }
    }
    // Paused while the tab is hidden: a phone in a pocket would otherwise keep
    // asking for a position nobody is looking at, on the customer's data. It
    // asks once straight away on return, so the pin is current when seen.
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => { if (timer) return; void update(); timer = setInterval(() => void update(), 10000); };
    const stop = () => { if (timer) clearInterval(timer); timer = undefined; };
    const onVisibility = () => (document.visibilityState === "hidden" ? stop() : start());
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { cancelled = true; stop(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [ready, bookingId, following, useSharedTracking]);
  useEffect(()=>{ if (trackingSnapshot!==undefined)readShared.current?.(trackingSnapshot); },[ready,bookingId,trackingSnapshot]);

  // Said in one place, so the panel cannot contradict itself: a preview has no
  // General to report on, and a live request has whatever polling last learned.
  const caption = mapFailed
    ? "The map is unavailable. Use the written order updates below."
    : !bookingId
      ? "Route preview. A General has not been assigned."
      : !following
        ? "Live location is not shown for this request."
        : live || "Waiting for the first location update.";

  if (!token?.startsWith("pk.")) return <div className={`card-surface flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`} style={{ height }}><p className="font-medium">Map unavailable</p><p className="max-w-sm text-sm text-muted">You can still review written addresses and order updates. No live location is being shown.</p></div>;
  return <div className={`overflow-hidden rounded-2xl border border-border bg-surface ${className}`}><div ref={container} style={{ height: mapFailed ? 0 : height, width: "100%" }} aria-label="Route and last reported location map" /><div className="px-4 py-3" role="status">{mapFailed && <><p className="font-medium">Map unavailable</p><p className="text-sm text-muted">Continue using the address fields and written updates.</p><p className="text-sm">Pickup: {pickup?.address || "Choose a pickup address"}</p><p className="text-sm">Destination: {dropoff?.address || "Choose a destination"}</p></>}<p className="text-xs text-muted">{caption}</p></div></div>;
}

/** Add the route, or update the one already drawn. */
function drawRoute(m: mapboxgl.Map, coords: [number, number][]) {
  const data: GeoJSON.Feature<GeoJSON.LineString> = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } };
  const source = m.getSource("route") as mapboxgl.GeoJSONSource | undefined;
  if (source) { source.setData(data); return; }
  if (coords.length < 2) return;
  m.addSource("route", { type: "geojson", data });
  // Under the pins, so a marker is never hidden by the line it belongs to.
  m.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#000", "line-opacity": 0.14, "line-width": 8 } });
  m.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PICKUP, "line-width": 4 } });
}

/**
 * Move a driver pin to where it now is, over about a second.
 *
 * A GPS fix arrives every ten seconds. Setting the position outright makes the
 * pin jump the whole distance at once, which looks like an error; easing it
 * reads as a vehicle that kept moving between fixes. It is honest as long as it
 * only ever travels between two positions the device actually reported, which is
 * why nothing here extrapolates past the newest one.
 */
function glide(held: { marker: mapboxgl.Marker; frame?: number }, to: LngLat) {
  if (held.frame) cancelAnimationFrame(held.frame);
  const at = held.marker.getLngLat();
  const from: LngLat = [at.lng, at.lat];
  if (stillness() || sameSpot(from, to)) {
    held.marker.setLngLat(to);
    held.frame = undefined;
    return;
  }
  const started = performance.now();
  const step = (now: number) => {
    const t = (now - started) / GLIDE_MS;
    held.marker.setLngLat(interpolate(from, to, ease(t)));
    held.frame = t < 1 ? requestAnimationFrame(step) : undefined;
  };
  held.frame = requestAnimationFrame(step);
}
