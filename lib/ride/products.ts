/**
 * ride products for nowww (SA / ZAR).
 * Interim NOWWW tariff: max(minimum, base + road kilometres). No time fee or surge.
 */

export type RideProductId =
  | "go"
  | "comfort"
  | "xl"
  | "black"
  | "moto";

export type ActiveRideProductId = Exclude<RideProductId, "black" | "moto">;

export type RideProduct = {
  id: RideProductId;
  name: string;
  shortName: string;
  description: string;
  capacity: number;
  /** Relative eta offset minutes vs baseline */
  etaOffset: number;
  /** Multiplier on demand/surge for this tier */
  surgeWeight: number;
  pricing: {
    base: number;
    perKm: number;
    perMin: number;
    bookingFee: number;
    minimum: number;
  };
  badge?: string;
};

export const RIDE_PRODUCTS: readonly (RideProduct & {id: ActiveRideProductId})[] = [
  {
    id: "go",
    name: "nowww Go",
    shortName: "Go",
    description: "Affordable everyday rides",
    capacity: 4,
    etaOffset: 0,
    surgeWeight: 1,
    pricing: {
      base: 12,
      perKm: 9.55,
      perMin: 0,
      bookingFee: 0,
      minimum: 35,
    },
  },
  {
    id: "comfort",
    name: "nowww Comfort",
    shortName: "Comfort",
    description: "Newer cars, extra legroom",
    capacity: 4,
    etaOffset: 1,
    surgeWeight: 1,
    pricing: {
      base: 18,
      perKm: 15.55,
      perMin: 0,
      bookingFee: 0,
      minimum: 48,
    },
    badge: "Popular",
  },
  {
    id: "xl",
    name: "nowww XL",
    shortName: "XL",
    description: "Vans for up to 6",
    capacity: 6,
    etaOffset: 3,
    surgeWeight: 1,
    pricing: {
      base: 28,
      perKm: 25.55,
      perMin: 0,
      bookingFee: 0,
      minimum: 75,
    },
  },
];

// Keep historical labels and fare metadata without offering these tiers for a new request.
const RETIRED_RIDE_PRODUCTS: readonly RideProduct[] = [
  {
    id: "black",
    name: "nowww Black",
    shortName: "Black",
    description: "Premium black cars",
    capacity: 4,
    etaOffset: 4,
    surgeWeight: 1,
    pricing: {
      base: 45,
      perKm: 22,
      perMin: 0,
      bookingFee: 0,
      minimum: 140,
    },
    badge: "Premium",
  },
  {
    id: "moto",
    name: "nowww Moto",
    shortName: "Moto",
    description: "Fast bikes for one",
    capacity: 1,
    etaOffset: -1,
    surgeWeight: 1,
    pricing: {
      base: 8,
      perKm: 6.5,
      perMin: 0,
      bookingFee: 0,
      minimum: 25,
    },
  },
];

export function isActiveRideProductId(id: unknown): id is ActiveRideProductId {
  return RIDE_PRODUCTS.some(product => product.id === id);
}

export function getRideProduct(id: string): RideProduct | undefined {
  return RIDE_PRODUCTS.find(p => p.id === id) ?? RETIRED_RIDE_PRODUCTS.find(p => p.id === id);
}
