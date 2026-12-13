import { MapPinOff } from "lucide-react";
import { projectRoadSketch, ROUTE_SKETCH_HEIGHT, ROUTE_SKETCH_WIDTH } from "@/lib/ride/route-sketch";

export function RouteFallback({
  pickup, destination, coordinates, tracking, compact,
}: {
  pickup?: string; destination?: string; coordinates?: unknown; tracking: boolean; compact: boolean;
}) {
  const route = projectRoadSketch(coordinates);
  return (
    <div className={compact ? "p-3" : "p-4 sm:p-5"}>
      <p role="status" className="mb-2 flex items-center gap-2 text-xs font-medium text-muted">
        <MapPinOff className="size-4 shrink-0" aria-hidden="true" />
        Interactive map unavailable
      </p>
      {route && (
        <figure className="mb-4 rounded-2xl border border-border bg-primary/5 px-3 pt-2">
          <svg
            viewBox={`0 0 ${ROUTE_SKETCH_WIDTH} ${ROUTE_SKETCH_HEIGHT}`}
            className="mx-auto block h-auto max-h-36 w-full max-w-md text-primary"
            aria-hidden="true"
          >
            <polyline fill="none" stroke="currentColor" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" opacity=".15" points={route.line.join(" ")} />
            <polyline fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" points={route.line.join(" ")} />
            <circle cx={route.start[0]} cy={route.start[1]} r="7" fill="var(--surface)" stroke="currentColor" strokeWidth="3" />
            <rect x={route.end[0] - 5} y={route.end[1] - 5} width="10" height="10" rx="2" fill="currentColor" />
          </svg>
          <figcaption className="pb-3 text-xs text-muted">Road-route diagram. Not for navigation.</figcaption>
        </figure>
      )}
      <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border text-sm">
        <div className="grid grid-cols-[5.25rem_1fr] gap-2 px-3 py-3">
          <dt className="font-medium">Pickup</dt><dd className="min-w-0 break-words text-muted">{pickup || "Not selected"}</dd>
        </div>
        <div className="grid grid-cols-[5.25rem_1fr] gap-2 px-3 py-3">
          <dt className="font-medium">Destination</dt><dd className="min-w-0 break-words text-muted">{destination || "Not selected"}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {tracking ? "Follow the written tracking updates for this request." :
          route ? "Check the addresses and fare before confirming." :
          "Select your addresses to get a road-route estimate."}
      </p>
    </div>
  );
}
