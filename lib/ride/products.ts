/**
 * Uber-style ride products for nowww (SA / ZAR).
 * Pricing mirrors Uber-style components: base + per-km + per-min + booking fee + min.
 */

export type RideProductId =
  | "go"
  | "comfort"
  | "xl"
  | "black"
  | "moto";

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

export const RIDE_PRODUCTS: RideProduct[] = [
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
      perKm: 9.5,
      perMin: 1.15,
      bookingFee: 5,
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
    surgeWeight: 1.05,
    pricing: {
      base: 18,
      perKm: 12.5,
      perMin: 1.45,
      bookingFee: 6,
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
    surgeWeight: 1.1,
    pricing: {
      base: 28,
      perKm: 15.5,
      perMin: 1.75,
      bookingFee: 8,
      minimum: 75,
    },
  },
  {
    id: "black",
    name: "nowww Black",
    shortName: "Black",
    description: "Premium black cars",
    capacity: 4,
    etaOffset: 4,
    surgeWeight: 1.15,
    pricing: {
      base: 45,
      perKm: 22,
      perMin: 2.4,
      bookingFee: 12,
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
    surgeWeight: 0.9,
    pricing: {
      base: 8,
      perKm: 6.5,
      perMin: 0.85,
      bookingFee: 3,
      minimum: 25,
    },
  },
];

export function getRideProduct(id: string): RideProduct | undefined {
  return RIDE_PRODUCTS.find((p) => p.id === id);
}
