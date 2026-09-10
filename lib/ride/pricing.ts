import { fareForDistance } from "@/lib/ride/tariffs";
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
  /** Display range low–high */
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

/** Interim pilot fares do not simulate demand or charge surge. */
export function computeSurgeMultiplier(now = new Date()): { multiplier: number; reason?: string } {
  void now;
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
  const fare = fareForDistance(metrics.distanceKm, product.id);
  return { base: fare.baseCents / 100, distance: fare.distanceCents / 100, time: 0, bookingFee: 0, surge: 0, subtotal: (fare.baseCents + fare.distanceCents) / 100, total: fare.totalCents / 100, currency: "ZAR", minimumApplied: fare.minimumAdjustmentCents > 0 };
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
    // fare range (±7%)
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

  // Sort by price ascending (Go-first product list)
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
