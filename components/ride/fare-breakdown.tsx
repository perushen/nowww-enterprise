"use client";
import { formatZar } from "@/lib/utils";

/**
 * The fare, itemised exactly as the tariff computes it.
 *
 * This takes `fareForDistance`'s own output rather than a display shape of its
 * own. The version it replaced listed "Time (N min)", "Booking fee" and a surge
 * row; the interim tariff has no time component, no booking fee and no surge, so
 * those rows were always R 0.00 and the time row implied a time-based price that
 * does not exist. What the tariff actually has is a base, a per-kilometre
 * charge, and a top-up when the two come to less than the minimum -- so those
 * are the rows, and the top-up is only shown when it applied.
 */
export type FareParts = {
  baseCents: number;
  perKmCents: number;
  distanceCents: number;
  minimumCents: number;
  minimumAdjustmentCents: number;
  totalCents: number;
};

export function FareBreakdown({ fare, distanceKm }: { fare: FareParts; distanceKm: number }) {
  const rows: Array<{ label: string; cents: number }> = [
    { label: "Base fare", cents: fare.baseCents },
    { label: `${distanceKm.toFixed(1)} km at ${formatZar(fare.perKmCents / 100)}/km`, cents: fare.distanceCents },
  ];
  if (fare.minimumAdjustmentCents > 0) {
    rows.push({ label: `Minimum fare top-up to ${formatZar(fare.minimumCents / 100)}`, cents: fare.minimumAdjustmentCents });
  }
  return (
    <dl className="fare-rows">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>{formatZar(row.cents / 100)}</dd>
        </div>
      ))}
      <div className="fare-total">
        <dt>Total</dt>
        <dd>{formatZar(fare.totalCents / 100)}</dd>
      </div>
      <p className="fare-note">No time fee and no surge. This fare does not change while it is valid.</p>
    </dl>
  );
}
