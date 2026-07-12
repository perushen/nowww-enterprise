import {
  estimateDurationMin,
  estimateRoadKm,
  type LatLng,
} from "@/lib/ride/geo";
import {
  getRideProduct,
  RIDE_PRODUCTS,
  type RideProduct,
  type RideProductId,
} from "@/lib/ride/products";

export type FareBreakdown = {
  base: number;
  distance: number;
  time: number;
  bookingFee: number;
  surge: number;
  subtotal: number;
  total: number;
  currency: "ZAR";
  minimumApplied: boolean;
};

export type RideQuote = {
  productId: RideProductId;
  product: RideProduct;
  fare: FareBreakdown;
  /** Display range Uber-style low–high */
  fareLow: number;
  fareHigh: number;
  etaPickupMin: number;
  tripMin: number;
  distanceKm: number;
};

export type TripMetrics = {
  distanceKm: number;
  tripMin: number;
  surgeMultiplier: number;
  surgeReason?: string;
};

/** Time-of-day + weekend demand model (Uber-style surge simulation) */
export function computeSurgeMultiplier(now = new Date()): {
  multiplier: number;
  reason?: string;
} {
  const hour = now.getHours();
  const day = now.getDay(); // 0 Sun
  const isWeekend = day === 0 || day === 6;

  // Peak commute
  if ((hour >= 7 && hour < 9) || (hour >= 16 && hour < 19)) {
    return {
      multiplier: isWeekend ? 1.25 : 1.45,
      reason: "Peak demand",
    };
  }
  // Late night
  if (hour >= 22 || hour < 5) {
    return {
      multiplier: 1.35,
      reason: "Late night",
    };
  }
  // Friday/Sat evening
  if (isWeekend && hour >= 18 && hour < 23) {
    return {
      multiplier: 1.5,
      reason: "Weekend evening",
    };
  }
  // Lunch
  if (hour >= 12 && hour < 14) {
    return { multiplier: 1.15, reason: "Lunch rush" };
  }
  return { multiplier: 1 };
}

export function getTripMetrics(
  pickup: LatLng,
  dropoff: LatLng,
  now = new Date(),
): TripMetrics {
  const distanceKm = estimateRoadKm(pickup, dropoff);
  const tripMin = estimateDurationMin(distanceKm);
  const surge = computeSurgeMultiplier(now);
  return {
    distanceKm: Math.round(distanceKm * 100) / 100,
    tripMin,
    surgeMultiplier: surge.multiplier,
    surgeReason: surge.reason,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function calculateFare(
  product: RideProduct,
  metrics: TripMetrics,
): FareBreakdown {
  const { pricing } = product;
  const surgeMul = metrics.surgeMultiplier * product.surgeWeight;

  const base = pricing.base;
  const distance = pricing.perKm * metrics.distanceKm;
  const time = pricing.perMin * metrics.tripMin;
  const bookingFee = pricing.bookingFee;
  const raw = (base + distance + time + bookingFee) * surgeMul;
  const minimumApplied = raw < pricing.minimum * surgeMul;
  const total = minimumApplied
    ? round2(pricing.minimum * Math.max(1, surgeMul * 0.95))
    : round2(raw);
  const surgeAmount = round2(total - (base + distance + time + bookingFee));

  return {
    base: round2(base),
    distance: round2(distance),
    time: round2(time),
    bookingFee: round2(bookingFee),
    surge: Math.max(0, surgeAmount),
    subtotal: round2(base + distance + time + bookingFee),
    total,
    currency: "ZAR",
    minimumApplied,
  };
}

export function quoteAllProducts(
  pickup: LatLng,
  dropoff: LatLng,
  options?: { pickupEtaBase?: number; now?: Date },
): { metrics: TripMetrics; quotes: RideQuote[] } {
  const metrics = getTripMetrics(pickup, dropoff, options?.now);
  const pickupEtaBase = options?.pickupEtaBase ?? 4;

  const quotes: RideQuote[] = RIDE_PRODUCTS.map((product) => {
    const fare = calculateFare(product, metrics);
    // Uber-style fare range (±7%)
    const fareLow = round2(fare.total * 0.93);
    const fareHigh = round2(fare.total * 1.07);
    const etaPickupMin = Math.max(
      1,
      pickupEtaBase + product.etaOffset,
    );
    return {
      productId: product.id,
      product,
      fare,
      fareLow,
      fareHigh,
      etaPickupMin,
      tripMin: metrics.tripMin + product.etaOffset,
      distanceKm: metrics.distanceKm,
    };
  });

  // Sort by price ascending (Uber list order often Go first)
  quotes.sort((a, b) => a.fare.total - b.fare.total);

  return { metrics, quotes };
}

export function quoteProduct(
  productId: string,
  pickup: LatLng,
  dropoff: LatLng,
  options?: { pickupEtaBase?: number; now?: Date },
): RideQuote | null {
  const product = getRideProduct(productId);
  if (!product) return null;
  const { quotes } = quoteAllProducts(pickup, dropoff, options);
  return quotes.find((q) => q.productId === product.id) ?? null;
}
