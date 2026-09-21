"use client";
import { Bike, Bus, Car, Users } from "lucide-react";
import { RIDE_PRODUCTS, type RideProductId } from "@/lib/ride/products";
import { formatZar } from "@/lib/utils";

/**
 * Pick a ride, the way a person expects to: cards you tap, not a dropdown.
 *
 * WHAT IS NOT HERE, AND WHY. No pickup ETA and no price range.
 *
 * The obvious version of this screen puts "3 min away" and "R48–R55" on every
 * card. Neither number exists. The interim tariff is max(minimum, base + road
 * kilometres) with no time component and no surge, so a fare is exact rather
 * than a band, and a pickup ETA would need a route from a specific General who
 * has not been assigned yet. The module this replaced offered both: it took an
 * `etaPickupMin` derived from a hardcoded base of four minutes plus a per-tier
 * offset, and a fareLow/fareHigh of the total minus and plus seven percent. Put
 * on screen, those are invented numbers presented as measurements.
 *
 * So a card carries what is true before a fare is quoted -- the tier, what it
 * is, how many it seats -- and the exact fare appears once the server has
 * priced the real road route. `price` is therefore optional by design, not by
 * oversight: absent means not yet known, and the card says so rather than
 * guessing.
 */

const SEAT_ICON: Record<RideProductId, typeof Car> = {
  go: Car,
  comfort: Car,
  xl: Bus,
  black: Car,
  moto: Bike,
};

export function RideOptions({
  selected,
  onSelect,
  /** Cents for the selected tier, once a real route has been priced. */
  price,
  disabled = false,
}: {
  selected: string;
  onSelect: (id: RideProductId) => void;
  price?: number | null;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Ride options" className="ride-options">
      {RIDE_PRODUCTS.map((product) => {
        const active = selected === product.id;
        const Icon = SEAT_ICON[product.id];
        return (
          <button
            key={product.id}
            type="button"
            className="ride-option"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onSelect(product.id)}
          >
            <span className="ride-option-mark" aria-hidden>
              <Icon size={20} />
            </span>
            <span>
              {product.name}
              {product.badge && <em className="ride-option-badge">{product.badge}</em>}
              <small>{product.description}</small>
            </span>
            <span className="ride-option-meta">
              <span className="ride-option-seats">
                <Users size={12} aria-hidden /> {product.capacity}
                <span className="sr-only"> seats</span>
              </span>
              {/* Only the priced tier shows a fare. The others genuinely are
                  not known until the route is priced for them. */}
              {active && typeof price === "number" ? (
                <strong className="ride-option-fare">{formatZar(price / 100)}</strong>
              ) : (
                <em className="ride-option-hint">{active ? "Get a fare" : ""}</em>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
