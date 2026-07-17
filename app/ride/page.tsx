"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Car,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Shield,
  Star,
  X,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { LiveMap } from "@/components/map/live-map";
import { AddressSearch } from "@/components/map/address-search";
import {
  RideProductList,
  type RideQuoteItem,
} from "@/components/ride/ride-product-list";
import { FareBreakdown } from "@/components/ride/fare-breakdown";
import { useSession } from "@/lib/store";
import { MAP_DEFAULTS } from "@/lib/mapbox";
import { cn } from "@/lib/utils";

type Step = "where" | "choose" | "confirm" | "matching" | "trip";

type Coord = { lat: number; lng: number };

type Metrics = {
  distanceKm: number;
  tripMin: number;
  surgeMultiplier: number;
  surgeReason?: string;
};

const presets = [
  { chip: "Airport", place: MAP_DEFAULTS.places.airport },
  { chip: "CBD", place: MAP_DEFAULTS.places.cbd },
  { chip: "Gateway", place: MAP_DEFAULTS.places.gateway },
  { chip: "Beachfront", place: MAP_DEFAULTS.places.ushaka },
];

const MOCK_DRIVERS = [
  { name: "Thabo N.", rating: 4.92, trips: 1240, vehicle: "Toyota Corolla · ND 482 GP", plate: "ND 482 GP", color: "White" },
  { name: "Aisha K.", rating: 4.98, trips: 890, vehicle: "VW Polo · ND 119 GP", plate: "ND 119 GP", color: "Silver" },
  { name: "Johan M.", rating: 4.87, trips: 2103, vehicle: "Hyundai i20 · ND 901 GP", plate: "ND 901 GP", color: "Grey" },
];

export default function RidePage() {
  const router = useRouter();
  const profile = useSession();
  const homePlace = useSession((s) => s.homePlace);
  const workPlace = useSession((s) => s.workPlace);
  const setSavedPlace = useSession((s) => s.setSavedPlace);

  const [step, setStep] = useState<Step>("where");
  const [pickup, setPickup] = useState<string>(MAP_DEFAULTS.places.umhlanga.label);
  const [dropoff, setDropoff] = useState<string>(MAP_DEFAULTS.places.airport.label);
  const [pickupCoord, setPickupCoord] = useState<Coord>({
    lat: MAP_DEFAULTS.places.umhlanga.lat,
    lng: MAP_DEFAULTS.places.umhlanga.lng,
  });
  const [dropoffCoord, setDropoffCoord] = useState<Coord>({
    lat: MAP_DEFAULTS.places.airport.lat,
    lng: MAP_DEFAULTS.places.airport.lng,
  });

  const [quotes, setQuotes] = useState<RideQuoteItem[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [routeCoords, setRouteCoords] = useState<[number, number][] | undefined>();
  const [estimating, setEstimating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [matchProgress, setMatchProgress] = useState(0);
  const [driver, setDriver] = useState<(typeof MOCK_DRIVERS)[0] | null>(null);


  const selected = useMemo(
    () => quotes.find((q) => q.productId === selectedId) ?? null,
    [quotes, selectedId],
  );

  const loadEstimates = useCallback(async () => {
    setEstimating(true);
    setError(null);
    try {
      const [estRes, dirRes] = await Promise.all([
        fetch("/api/ride/estimate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pickup: { ...pickupCoord, address: pickup },
            dropoff: { ...dropoffCoord, address: dropoff },
          }),
        }),
        fetch("/api/ride/directions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pickup: pickupCoord,
            dropoff: dropoffCoord,
          }),
        }),
      ]);

      const est = await estRes.json();
      if (!estRes.ok) throw new Error(est.error || "Could not get prices");

      setQuotes(est.quotes ?? []);
      setMetrics(est.metrics ?? null);
      if (!selectedId && est.quotes?.[0]) {
        setSelectedId(est.quotes[0].productId);
      } else if (
        selectedId &&
        !est.quotes?.some((q: RideQuoteItem) => q.productId === selectedId)
      ) {
        setSelectedId(est.quotes?.[0]?.productId ?? null);
      }

      if (dirRes.ok) {
        const dir = await dirRes.json();
        const coords = dir.geometry?.coordinates as [number, number][] | undefined;
        if (coords?.length) setRouteCoords(coords);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Estimate failed");
    } finally {
      setEstimating(false);
    }
  }, [pickup, dropoff, pickupCoord, dropoffCoord, selectedId]);

  async function goToChoose() {
    if (!pickup.trim() || !dropoff.trim()) {
      setError("Enter pickup and dropoff");
      return;
    }
    await loadEstimates();
    setStep("choose");
  }

  async function bookRide() {
    if (!selected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RIDE",
          total: selected.fare.total,
          userName: profile.name || undefined,
          userEmail: profile.email || undefined,
          userPhone: profile.phone || undefined,
          pickup: {
            address: pickup,
            city: profile.city || "Durban",
            lat: pickupCoord.lat,
            lng: pickupCoord.lng,
          },
          dropoff: {
            address: dropoff,
            city: profile.city || "Durban",
            lat: dropoffCoord.lat,
            lng: dropoffCoord.lng,
          },
          aiAgentLog: {
            source: "ride-module",
            productId: selected.productId,
            productName: selected.name,
            fare: selected.fare,
            fareLow: selected.fareLow,
            fareHigh: selected.fareHigh,
            metrics,
            etaPickupMin: selected.etaPickupMin,
            tripMin: selected.tripMin,
            distanceKm: selected.distanceKm,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Booking failed");
      setBookingId(data.booking.id);
      setStep("matching");
      setMatchProgress(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Booking failed");
    } finally {
      setLoading(false);
    }
  }

  // Matching animation → assign mock driver
  useEffect(() => {
    if (step !== "matching") return;
    setMatchProgress(0);
    const start = Date.now();
    const duration = 3200;
    const tick = window.setInterval(() => {
      const p = Math.min(100, ((Date.now() - start) / duration) * 100);
      setMatchProgress(p);
      if (p >= 100) {
        window.clearInterval(tick);
        setDriver(MOCK_DRIVERS[Math.floor(Math.random() * MOCK_DRIVERS.length)]);
        setStep("trip");
      }
    }, 80);
    return () => window.clearInterval(tick);
  }, [step]);

  function reset() {
    setBookingId(null);
    setDriver(null);
    setMatchProgress(0);
    setStep("where");
  }

  const mapHeight =
    step === "where"
      ? "min(42vh, 320px)"
      : step === "choose" || step === "confirm"
        ? "min(36vh, 280px)"
        : "min(40vh, 300px)";

  return (
    <AppShell>
      <div className="relative flex min-h-[calc(100dvh-4rem)] flex-col lg:min-h-[calc(100dvh-5rem)]">
        {/* Map - full bleed top */}
        <div className="relative w-full shrink-0" style={{ height: mapHeight }}>
          <LiveMap
            bookingId={bookingId}
            pickup={{
              lat: pickupCoord.lat,
              lng: pickupCoord.lng,
              address: pickup,
            }}
            dropoff={{
              lat: dropoffCoord.lat,
              lng: dropoffCoord.lng,
              address: dropoff,
            }}
            routeCoords={routeCoords}
            height="100%"
            className="h-full rounded-none border-0 sm:rounded-none"
            compact
          />
          {step !== "where" && (
            <button
              type="button"
              onClick={() => {
                if (step === "choose") setStep("where");
                else if (step === "confirm") setStep("choose");
                else if (step === "trip" || step === "matching") {
                  /* stay */
                }
              }}
              className={cn(
                "absolute left-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/70 text-white backdrop-blur",
                (step === "matching" || step === "trip") && "hidden",
              )}
              aria-label="Back"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          {metrics && step !== "where" && (
            <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-black/75 px-4 py-1.5 text-xs text-zinc-300 backdrop-blur">
              <span>{metrics.distanceKm.toFixed(1)} km</span>
              <span className="text-zinc-600">·</span>
              <span>{metrics.tripMin} min</span>
              {metrics.surgeMultiplier > 1.05 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-amber-300">
                    {metrics.surgeMultiplier.toFixed(1)}x demand
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Bottom sheet */}
        <div className="relative z-10 -mt-4 flex flex-1 flex-col rounded-t-3xl border-t border-white/10 bg-[#08080a] px-4 pb-8 pt-4 sm:px-6 lg:mx-auto lg:w-full lg:max-w-xl">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15" />

          {/* WHERE */}
          {step === "where" && (
            <div className="space-y-4">
              <div>
                <h1 className="type-title text-[1.75rem]">Where to?</h1>
                <p className="mt-1 text-sm text-zinc-500">
                  Transparent ZAR pricing across nowww ride products
                </p>
              </div>

              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex gap-3">
                  <div className="flex flex-col items-center pt-3">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-400" />
                    <span className="my-1 w-px flex-1 bg-white/15" />
                    <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                  </div>
                  <div className="flex-1 space-y-2">
                    <AddressSearch
                      label="Pickup"
                      value={pickup}
                      onChange={setPickup}
                      onSelect={(p) => {
                        setPickup(p.address);
                        setPickupCoord({ lat: p.lat, lng: p.lng });
                      }}
                      placeholder="Pickup location"
                    />
                    <AddressSearch
                      label="Dropoff"
                      value={dropoff}
                      onChange={setDropoff}
                      onSelect={(p) => {
                        setDropoff(p.address);
                        setDropoffCoord({ lat: p.lat, lng: p.lng });
                      }}
                      placeholder="Where to?"
                    />
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-zinc-500">
                  Saved & popular
                </p>
                <div className="flex flex-wrap gap-2">
                  {homePlace && (
                    <button
                      type="button"
                      onClick={() => {
                        setDropoff(homePlace.address);
                        if (homePlace.lat != null && homePlace.lng != null) {
                          setDropoffCoord({
                            lat: homePlace.lat,
                            lng: homePlace.lng,
                          });
                        }
                      }}
                      className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary"
                    >
                      Home
                    </button>
                  )}
                  {workPlace && (
                    <button
                      type="button"
                      onClick={() => {
                        setDropoff(workPlace.address);
                        if (workPlace.lat != null && workPlace.lng != null) {
                          setDropoffCoord({
                            lat: workPlace.lat,
                            lng: workPlace.lng,
                          });
                        }
                      }}
                      className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs text-primary"
                    >
                      Work
                    </button>
                  )}
                  {presets.map(({ chip, place }) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setDropoff(place.label);
                        setDropoffCoord({ lat: place.lat, lng: place.lng });
                      }}
                      className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-primary/40 hover:text-primary"
                    >
                      {chip}
                    </button>
                  ))}
                  {!homePlace && (
                    <button
                      type="button"
                      onClick={() =>
                        setSavedPlace("home", {
                          label: "Home",
                          address: dropoff,
                          lat: dropoffCoord.lat,
                          lng: dropoffCoord.lng,
                        })
                      }
                      className="rounded-full border border-dashed border-white/15 px-3 py-1.5 text-xs text-zinc-500"
                    >
                      Save dropoff as Home
                    </button>
                  )}
                </div>
              </div>

              {error && <p className="text-sm text-red-400">{error}</p>}

              <Button
                size="lg"
                className="w-full"
                onClick={() => void goToChoose()}
                disabled={estimating}
              >
                {estimating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Navigation className="h-4 w-4" />
                )}
                See prices
              </Button>
            </div>
          )}

          {/* CHOOSE PRODUCT */}
          {step === "choose" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs text-zinc-500">
                    <MapPin className="mr-1 inline h-3 w-3 text-blue-400" />
                    {pickup}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-medium text-white">
                    <MapPin className="mr-1 inline h-3 w-3 text-primary" />
                    {dropoff}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadEstimates()}
                  className="shrink-0 text-xs font-medium text-primary"
                >
                  Refresh
                </button>
              </div>

              {metrics?.surgeMultiplier && metrics.surgeMultiplier > 1.1 && (
                <div className="mb-3 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100">
                  Higher demand
                  {metrics.surgeReason ? ` · ${metrics.surgeReason}` : ""}. Prices
                  include a temporary adjustment.
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto pb-3">
                {estimating && quotes.length === 0 ? (
                  <div className="flex justify-center py-10">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                ) : (
                  <RideProductList
                    quotes={quotes}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                  />
                )}
              </div>

              {error && <p className="mb-2 text-sm text-red-400">{error}</p>}

              <Button
                size="lg"
                className="mt-2 w-full"
                disabled={!selected}
                onClick={() => setStep("confirm")}
              >
                Choose {selected?.shortName ?? "ride"}
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          {/* CONFIRM */}
          {step === "confirm" && selected && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold tracking-tight">
                  Confirm {selected.name}
                </h2>
                <p className="mt-1 text-sm text-zinc-500">
                  {selected.etaPickupMin} min pickup · {selected.tripMin} min trip
                </p>
              </div>

              <div className="card-surface p-4">
                <FareBreakdown
                  fare={selected.fare}
                  distanceKm={selected.distanceKm}
                  tripMin={selected.tripMin}
                  surgeReason={metrics?.surgeReason}
                  productName={selected.name}
                />
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-zinc-400">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <p>
                  Final fare may vary with traffic and route changes. You will
                  see the total before payment.
                </p>
              </div>

              {error && <p className="text-sm text-red-400">{error}</p>}

              <Button
                size="lg"
                className="w-full"
                onClick={() => void bookRide()}
                disabled={loading}
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Car className="h-4 w-4" />
                )}
                Request {selected.shortName} · R {selected.fare.total.toFixed(0)}
              </Button>
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setStep("choose")}
              >
                Change ride
              </Button>
            </div>
          )}

          {/* MATCHING */}
          {step === "matching" && (
            <div className="space-y-6 py-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/15">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
              <div>
                <h2 className="text-xl font-bold">Finding your driver</h2>
                <p className="mt-2 text-sm text-zinc-400">
                  Matching nearby {selected?.name ?? "drivers"}…
                </p>
              </div>
              <div className="mx-auto h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-100"
                  style={{ width: `${matchProgress}%` }}
                />
              </div>
              <p className="text-xs text-zinc-600">
                Booking {bookingId?.slice(0, 10)}…
              </p>
              <Button variant="outline" size="sm" onClick={reset}>
                <X className="h-4 w-4" />
                Cancel
              </Button>
            </div>
          )}

          {/* TRIP */}
          {step === "trip" && selected && driver && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Driver on the way
                  </p>
                  <h2 className="mt-1 text-xl font-bold tracking-tight">
                    Arriving in {selected.etaPickupMin} min
                  </h2>
                </div>
                <div className="rounded-full bg-primary/15 px-3 py-1 text-sm font-bold text-primary">
                  R {selected.fare.total.toFixed(0)}
                </div>
              </div>

              <div className="card-surface flex items-center gap-4 p-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-lg font-bold text-primary">
                  {driver.name
                    .split(" ")
                    .map((n) => n[0])
                    .join("")}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{driver.name}</p>
                  <p className="flex items-center gap-1 text-sm text-zinc-400">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {driver.rating} · {driver.trips} trips
                  </p>
                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                    {driver.vehicle}
                  </p>
                </div>
                <button
                  type="button"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-primary"
                  aria-label="Call driver"
                >
                  <Phone className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-400" />
                  <div>
                    <p className="text-xs text-zinc-500">Pickup</p>
                    <p className="text-zinc-200">{pickup}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-sm bg-primary" />
                  <div>
                    <p className="text-xs text-zinc-500">Dropoff</p>
                    <p className="text-zinc-200">{dropoff}</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <Clock className="h-3.5 w-3.5" />
                Trip ~{selected.tripMin} min · {selected.distanceKm.toFixed(1)} km ·{" "}
                {selected.name}
              </div>

              {bookingId && (
                <div className="space-y-2">
                  <p className="text-center text-xs text-zinc-500">
                    Pay for your ride
                  </p>
                  <CheckoutButton bookingId={bookingId} />
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => router.push("/orders")}
                >
                  Track in Orders
                </Button>
                <Button variant="ghost" className="flex-1" onClick={reset}>
                  New ride
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
