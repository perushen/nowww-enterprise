import { getRideProduct } from "@/lib/ride/products";
export const TARIFF_VERSION = "nowww-interim-2026-09-08";
export const DELIVERY_TARIFF = { base: 12, perKm: 6.5, minimum: 25 };
export function fareForDistance(distanceKm: number, productId: string, service: "RIDE" | "DELIVERY" = "RIDE") {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 1000) throw Error("Invalid route distance");
  const tariff = service === "DELIVERY" ? DELIVERY_TARIFF : getRideProduct(productId)?.pricing;
  if (!tariff) throw Error("Unknown transport tier");
  const baseCents = Math.round(tariff.base * 100);
  const distanceCents = Math.round(tariff.perKm * 100 * distanceKm);
  const minimumCents = Math.round(tariff.minimum * 100);
  const minimumAdjustmentCents = Math.max(0, minimumCents - baseCents - distanceCents);
  return { version: TARIFF_VERSION, baseCents, perKmCents: Math.round(tariff.perKm * 100), distanceCents, minimumCents, minimumAdjustmentCents, totalCents: baseCents + distanceCents + minimumAdjustmentCents };
}
