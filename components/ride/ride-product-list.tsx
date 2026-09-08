"use client";

import { Users, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export type RideQuoteItem = {
  productId: string;
  name: string;
  shortName: string;
  description: string;
  capacity: number;
  badge?: string;
  fare: {
    base: number;
    distance: number;
    time: number;
    bookingFee: number;
    surge: number;
    subtotal: number;
    total: number;
    minimumApplied?: boolean;
  };
  fareLow: number;
  fareHigh: number;
  etaPickupMin: number;
  tripMin: number;
  distanceKm: number;
};

export function RideProductList({
  quotes,
  selectedId,
  onSelect,
}: {
  quotes: RideQuoteItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="space-y-2">
      {quotes.map((q) => {
        const active = selectedId === q.productId;
        return (
          <button
            key={q.productId}
            type="button"
            onClick={() => onSelect(q.productId)}
            className={cn(
              "flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3.5 text-left transition sm:gap-4 sm:px-4",
              active
                ? "border-primary bg-primary/10 shadow-[0_0_0_1px_rgb(0_255_159/0.25)]"
                : "border-foreground/10 bg-foreground/[0.03] hover:border-foreground/20 hover:bg-foreground/[0.05]",
            )}
          >
            <div
              className={cn(
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-foreground/8 text-primary",
              )}
            >
              {q.shortName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold tracking-tight text-foreground">
                  {q.name}
                </p>
                {q.badge && (
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    {q.badge}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted">
                {q.description}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {q.etaPickupMin} min away
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3 w-3" />
                  {q.capacity}
                </span>
                <span>{q.tripMin} min trip</span>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-base font-bold text-primary sm:text-lg">
                R {q.fare.total.toFixed(0)}
              </p>
              <p className="text-[10px] text-muted">
                R {q.fareLow.toFixed(0)}–{q.fareHigh.toFixed(0)}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
