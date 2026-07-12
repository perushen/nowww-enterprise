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
  className?: string;
  height?: number;
};

export function LiveMap({
  bookingId,
  pickup,
  dropoff,
  className = "",
  height = 320,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<mapboxgl.Marker[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tokenMissing, setTokenMissing] = useState(!isMapboxConfigured());
  const [driverCount, setDriverCount] = useState(0);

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
      attributionControl: true,
    });
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]);

  useEffect(() => {
    if (tokenMissing) return;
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
        ) => {
          const el = document.createElement("div");
          el.className = "nowww-map-pin";
          el.style.cssText = `
            width:14px;height:14px;border-radius:999px;
            background:${color};border:2px solid #0a0a0a;
            box-shadow:0 0 12px ${color};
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

        if (pickup?.lng && pickup?.lat) {
          addPin(pickup.lng, pickup.lat, "#60a5fa", `Pickup: ${pickup.address ?? ""}`);
        } else {
          // Default Umhlanga-ish pickup
          addPin(31.065, -29.725, "#60a5fa", "Pickup");
        }

        if (dropoff?.lng && dropoff?.lat) {
          addPin(dropoff.lng, dropoff.lat, "#00ff9f", `Dropoff: ${dropoff.address ?? ""}`);
        } else {
          addPin(31.12, -29.61, "#00ff9f", "Dropoff");
        }

        drivers.forEach((d) => {
          if (d.currentLng == null || d.currentLat == null) return;
          addPin(
            d.currentLng,
            d.currentLat,
            "#fbbf24",
            `${d.user?.name ?? "Driver"} · ${d.vehicle ?? ""}`,
          );
        });

        if (hasPoint && markersRef.current.length > 1) {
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
  }, [bookingId, pickup, dropoff, tokenMissing]);

  if (tokenMissing) {
    return (
      <div
        className={`card-surface flex flex-col items-center justify-center gap-3 p-6 text-center ${className}`}
        style={{ height }}
      >
        <p className="text-sm font-medium text-primary">Mapbox not configured</p>
        <ol className="max-w-sm list-decimal space-y-1 pl-5 text-left text-xs text-gray-400">
          <li>
            Open{" "}
            <a
              href="https://console.mapbox.com/account/access-tokens/"
              target="_blank"
              rel="noreferrer"
              className="text-primary hover:underline"
            >
              Mapbox access tokens
            </a>
          </li>
          <li>
            Copy a public token starting with <code className="text-gray-300">pk.</code>
          </li>
          <li>
            Set <code className="text-gray-300">NEXT_PUBLIC_MAPBOX_TOKEN</code> in{" "}
            <code className="text-gray-300">.env</code>
          </li>
          <li>Restart <code className="text-gray-300">npm run dev</code></li>
        </ol>
        <div className="mt-1 h-2 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-primary/60" />
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-white/10 ${className}`}>
      <div ref={containerRef} style={{ height, width: "100%" }} />
      <div className="absolute bottom-3 left-3 rounded-full bg-black/70 px-3 py-1 text-[11px] text-gray-300 backdrop-blur">
        {driverCount} driver{driverCount === 1 ? "" : "s"} live
        {error ? ` · ${error}` : ""}
      </div>
    </div>
  );
}
