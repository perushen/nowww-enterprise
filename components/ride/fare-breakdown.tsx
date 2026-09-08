"use client";

export type FareParts = {
  base: number;
  distance: number;
  time: number;
  bookingFee: number;
  surge: number;
  subtotal: number;
  total: number;
  minimumApplied?: boolean;
};

export function FareBreakdown({
  fare,
  distanceKm,
  tripMin,
  surgeReason,
  productName,
}: {
  fare: FareParts;
  distanceKm: number;
  tripMin: number;
  surgeReason?: string;
  productName?: string;
}) {
  const rows = [
    { label: "Base fare", value: fare.base },
    {
      label: `Distance (${distanceKm.toFixed(1)} km)`,
      value: fare.distance,
    },
    { label: `Time (${tripMin} min)`, value: fare.time },
    { label: "Booking fee", value: fare.bookingFee },
  ];
  if (fare.surge > 0) {
    rows.push({
      label: surgeReason ? `Surge · ${surgeReason}` : "Demand adjustment",
      value: fare.surge,
    });
  }

  return (
    <div className="space-y-3">
      {productName && (
        <p className="text-sm font-semibold text-foreground">{productName}</p>
      )}
      <dl className="space-y-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between gap-4">
            <dt className="text-muted">{r.label}</dt>
            <dd className="tabular-nums text-foreground">R {r.value.toFixed(2)}</dd>
          </div>
        ))}
        {fare.minimumApplied && (
          <p className="text-[11px] text-warning/90">Minimum fare applied</p>
        )}
        <div className="flex justify-between border-t border-foreground/10 pt-2 text-base font-bold">
          <dt>Total</dt>
          <dd className="text-primary">R {fare.total.toFixed(2)}</dd>
        </div>
      </dl>
    </div>
  );
}
