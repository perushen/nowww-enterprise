"use client";

import { useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { getMapboxToken, isMapboxConfigured, MAP_DEFAULTS } from "@/lib/mapbox";

type DriverPin = {
  id: string;
  currentLat?: number | null;
  currentLng?: number | null;
  vehicle?: string;
  user?: { name?: string };
  status?: string;
};

type Props = {
  bookingId?: string | null;
  pickup?: { lat?: number; lng?: number; address?: string };
  dropoff?: { lat?: number; lng?: number; address?: string };
  /** GeoJSON LineString coordinates [lng, lat][] */
  routeCoords?: [number, number][];
  className?: string;
  height?: number | string;
  /** Hide chrome overlay for full-bleed map UIs */
  compact?: boolean;
};

const ROUTE_SOURCE = "nowww-route";
const ROUTE_LAYER = "nowww-route-line";

export function LiveMap({
  bookingId,
  pickup,
  dropoff,
  routeCoords,
  className = "",
  height = 320,
  compact = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tokenMissing, setTokenMissing] = useState(!isMapboxConfigured());
  const [driverCount, setDriverCount] = useState(0);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    const token = getMapboxToken();
    if (!token || !token.startsWith("pk.")) {
      setTokenMissing(true);
      return;
    }
    setTokenMissing(false);
    if (!containerRef.current || mapRef.current) return;

    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: MAP_DEFAULTS.style,
      center: [
        dropoff?.lng ?? pickup?.lng ?? MAP_DEFAULTS.center.lng,
        dropoff?.lat ?? pickup?.lat ?? MAP_DEFAULTS.center.lat,
      ],
      zoom: MAP_DEFAULTS.zoom,
      attributionControl: !compact,
    });
    if (!compact) {
      map.addControl(
        new mapboxgl.NavigationControl({ showCompass: false }),
        "top-right",
      );
    }
    map.on("load", () => setMapReady(true));
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Draw / update route polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !routeCoords || routeCoords.length < 2) return;

    const geojson: GeoJSON.Feature = {
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: routeCoords },
    };

    if (map.getSource(ROUTE_SOURCE)) {
      (map.getSource(ROUTE_SOURCE) as mapboxgl.GeoJSONSource).setData(geojson);
    } else {
      map.addSource(ROUTE_SOURCE, { type: "geojson", data: geojson });
      map.addLayer({
        id: ROUTE_LAYER,
        type: "line",
        source: ROUTE_SOURCE,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#00ff9f",
          "line-width": 4,
          "line-opacity": 0.85,
        },
      });
    }

    const bounds = new mapboxgl.LngLatBounds();
    routeCoords.forEach((c) => bounds.extend(c));
    map.fitBounds(bounds, { padding: 56, maxZoom: 14, duration: 600 });
  }, [routeCoords, mapReady]);

  useEffect(() => {
    if (tokenMissing || !mapReady) return;
    let cancelled = false;

    async function tick() {
      try {
        const q = bookingId ? `?bookingId=${bookingId}` : "";
        const res = await fetch(`/api/drivers/live${q}`);
        const data = await res.json();
        if (cancelled || !mapRef.current) return;

        const map = mapRef.current;
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = [];

        const drivers: DriverPin[] = data.drivers ?? [];
        setDriverCount(drivers.length);

        const bounds = new mapboxgl.LngLatBounds();
        let hasPoint = false;

        const addPin = (
          lng: number,
          lat: number,
          color: string,
          label: string,
          size = 14,
        ) => {
          const el = document.createElement("div");
          el.style.cssText = `
            width:${size}px;height:${size}px;border-radius:999px;
            background:${color};border:2px solid #0a0a0a;
            box-shadow:0 0 12px ${color}88;
          `;
          el.title = label;
          const marker = new mapboxgl.Marker({ element: el })
            .setLngLat([lng, lat])
            .setPopup(new mapboxgl.Popup({ offset: 12 }).setText(label))
            .addTo(map);
          markersRef.current.push(marker);
          bounds.extend([lng, lat]);
          hasPoint = true;
        };

        if (pickup?.lng != null && pickup?.lat != null) {
          addPin(
            pickup.lng,
            pickup.lat,
            "#60a5fa",
            `Pickup: ${pickup.address ?? ""}`,
            16,
          );
        }

        if (dropoff?.lng != null && dropoff?.lat != null) {
          addPin(
            dropoff.lng,
            dropoff.lat,
            "#00ff9f",
            `Dropoff: ${dropoff.address ?? ""}`,
            16,
          );
        }

        drivers.forEach((d) => {
          if (d.currentLng == null || d.currentLat == null) return;
          addPin(
            d.currentLng,
            d.currentLat,
            "#fbbf24",
            `${d.user?.name ?? "Driver"} · ${d.vehicle ?? ""}`,
            12,
          );
        });

        if (
          hasPoint &&
          markersRef.current.length > 1 &&
          (!routeCoords || routeCoords.length < 2)
        ) {
          map.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 800 });
        }
        setError(null);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Map update failed");
        }
      }
    }

    void tick();
    const id = setInterval(() => void tick(), 4000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [bookingId, pickup, dropoff, tokenMissing, mapReady, routeCoords]);

  if (tokenMissing) {
    return (
      <div
        className={`card-surface flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`}
        style={{ height }}
      >
        <p className="text-sm font-medium text-primary">Mapbox not configured</p>
        <p className="max-w-sm text-xs text-zinc-500">
          Add NEXT_PUBLIC_MAPBOX_TOKEN to enable live maps and routing.
        </p>
        <div className="relative h-full min-h-[120px] w-full overflow-hidden rounded-xl bg-[#0c1410]">
          <div
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(rgb(0 255 159 / 0.08) 1px, transparent 1px), linear-gradient(90deg, rgb(0 255 159 / 0.08) 1px, transparent 1px)",
              backgroundSize: "20px 20px",
            }}
          />
          <p className="absolute inset-0 flex items-center justify-center text-xs text-zinc-500">
            Map preview
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-white/10 ${className}`}
    >
      <div
        ref={containerRef}
        style={{
          height: typeof height === "number" ? height : height,
          width: "100%",
        }}
      />
      {!compact && (
        <div className="absolute bottom-3 left-3 rounded-full bg-black/70 px-3 py-1 text-[11px] text-zinc-300 backdrop-blur">
          {driverCount} driver{driverCount === 1 ? "" : "s"} live
          {error ? ` · ${error}` : ""}
        </div>
      )}
    </div>
  );
}
