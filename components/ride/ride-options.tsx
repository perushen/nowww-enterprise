"use client";
import { Bike, Bus, Car, Users } from "lucide-react";
import { RIDE_PRODUCTS, type RideProductId } from "@/lib/ride/products";
import { formatZar } from "@/lib/utils";

/**
 * Pick a ride, the way a person expects to: cards you tap, not a dropdown.
 *
 * Each card carries the fare for its own tier, priced off the one road route the
 * server already measured -- see fareOptions in lib/transport.ts. Those are real
 * fares, not estimates: same measured distance, same tariff function as the
 * signed quote. What separates the quoted tier from the rest is only that a
 * signed, payable quote exists for it, which the caller marks with `quotedId`.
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
  /** Cents per tier, off the measured route. Absent until something is priced. */
  prices,
  /** The tier a signed, payable quote exists for. */
  quotedId,
  disabled = false,
}: {
  selected: string;
  onSelect: (id: RideProductId) => void;
  prices?: Record<string, number> | null;
  quotedId?: string | null;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Ride options" className="ride-options">
      {RIDE_PRODUCTS.map((product) => {
        const active = selected === product.id;
        const quoted = quotedId === product.id;
        const cents = prices?.[product.id];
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
              {/* Absent means genuinely not known yet, so nothing is shown --
                  never a placeholder that could read as a price. */}
              {typeof cents === "number" ? (
                <strong className="ride-option-fare">
                  {formatZar(cents / 100)}
                  {quoted && <span className="sr-only"> — confirmed fare</span>}
                </strong>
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
