"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Car, Loader2, Navigation } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { LiveMap } from "@/components/map/live-map";
import { AddressSearch } from "@/components/map/address-search";
import { useSession } from "@/lib/store";
import { MAP_DEFAULTS } from "@/lib/mapbox";

const presets = [
  { chip: "Airport", place: MAP_DEFAULTS.places.airport },
  { chip: "CBD", place: MAP_DEFAULTS.places.cbd },
  { chip: "Gateway", place: MAP_DEFAULTS.places.gateway },
  { chip: "Beachfront", place: MAP_DEFAULTS.places.ushaka },
];

export default function RidePage() {
  const router = useRouter();
  const profile = useSession();
  const [pickup, setPickup] = useState<string>(MAP_DEFAULTS.places.umhlanga.label);
  const [dropoff, setDropoff] = useState<string>(MAP_DEFAULTS.places.airport.label);
  const [pickupCoord, setPickupCoord] = useState<{ lat: number; lng: number }>({
    lat: MAP_DEFAULTS.places.umhlanga.lat,
    lng: MAP_DEFAULTS.places.umhlanga.lng,
  });
  const [dropoffCoord, setDropoffCoord] = useState<{ lat: number; lng: number }>({
    lat: MAP_DEFAULTS.places.airport.lat,
    lng: MAP_DEFAULTS.places.airport.lng,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);

  const estimate = 89;

  async function bookRide() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RIDE",
          total: estimate,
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
          aiAgentLog: { source: "ride-page", estimate },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Booking failed");
      setBookingId(data.booking.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Booking failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-lg px-4 py-8 sm:px-6">
        <div className="mb-6">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            <Car className="h-6 w-6" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Ride</h1>
          <p className="mt-1 text-gray-400">
            Live Mapbox tracking and Stripe checkout.
          </p>
        </div>

        <div className="mb-6">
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
            height={240}
          />
        </div>

        {bookingId ? (
          <div className="card-surface space-y-4 p-6 text-center">
            <Navigation className="mx-auto h-10 w-10 text-primary" />
            <h2 className="text-xl font-bold">Driver matching</h2>
            <p className="text-sm text-gray-400">
              Booking{" "}
              <code className="text-primary">{bookingId.slice(0, 12)}…</code>
            </p>
            <p className="text-sm text-gray-300">
              {pickup} → {dropoff}
            </p>
            <p className="font-semibold text-primary">R {estimate.toFixed(2)}</p>
            <CheckoutButton bookingId={bookingId} label="Pay & confirm ride" />
            <Button
              variant="outline"
              className="w-full"
              onClick={() => router.push("/orders")}
            >
              Track in Orders
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => setBookingId(null)}>
              Book another
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <AddressSearch
              label="Pickup"
              value={pickup}
              onChange={setPickup}
              onSelect={(p) => {
                setPickup(p.address);
                setPickupCoord({ lat: p.lat, lng: p.lng });
              }}
              placeholder="Search SA address…"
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

            <div className="flex flex-wrap gap-2">
              {presets.map(({ chip, place }) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setDropoff(place.label);
                    setDropoffCoord({ lat: place.lat, lng: place.lng });
                  }}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:border-primary/40 hover:text-primary"
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="card-surface flex items-center justify-between p-4">
              <div>
                <p className="text-sm text-gray-400">Estimated fare</p>
                <p className="text-2xl font-bold text-primary">
                  R {estimate.toFixed(2)}
                </p>
              </div>
              <p className="text-xs text-gray-500">~18 min</p>
            </div>

            {error && <p className="text-sm text-red-400">{error}</p>}

            <Button
              size="lg"
              className="w-full"
              onClick={bookRide}
              disabled={loading}
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Request ride
            </Button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
