"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Driver = {
  name: string | null;
  vehicle: string;
  gpsAgeSeconds: number | null;
  gpsFresh: boolean;
  accuracyMetres: number | null;
};

type ActiveTrip = {
  id: string;
  type: string;
  status: string;
  fulfillment: string;
  amountCents: number;
  currency: string;
  customer: string | null;
  merchant: string | null;
  pickup: string | null;
  dropoff: string | null;
  pickupVerified: boolean;
  inStateSeconds: number | null;
  driver: Driver | null;
  flags: string[];
};

type MerchantWait = {
  id: string; type: string; merchant: string | null; customer: string | null;
  amountCents: number; waitingSeconds: number | null; overdue: boolean;
};

type DispatchWait = {
  id: string; type: string; customer: string | null; amountCents: number;
  pickup: string | null; wave: number; liveOffers: number;
  waitingSeconds: number | null; exhausted: boolean;
};

type Report = {
  active: ActiveTrip[];
  awaitingMerchant: MerchantWait[];
  awaitingDispatch: DispatchWait[];
  fleet: {
    drivers: Array<{ id: string; name: string | null; vehicle: string; category: string; status: string; gpsAgeSeconds: number | null; gpsFresh: boolean }>;
    online: number; busy: number; staleGps: number;
  };
  attention: {
    staleGpsOnActiveTrips: number; merchantsOverdue: number;
    dispatchExhausted: number; awaitingDispatch: number; activeTrips: number;
  };
  recentEvents: Array<{
    id: string; bookingId: string; event: string; actorType: string;
    previousState: string | null; nextState: string | null; createdAt: string;
  }>;
  config: { offerTtlSeconds: number; dispatchMaxSeconds: number; merchantResponseSeconds: number };
  checkedAt: string;
};

const REFRESH_MS = 10_000;

const money = (cents: number, currency = "ZAR") =>
  `${currency.toUpperCase()} ${(cents / 100).toFixed(2)}`;

function duration(seconds: number | null) {
  if (seconds == null) return "unknown";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Stat({ label, value, alarm }: { label: string; value: number; alarm?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${alarm && value > 0 ? "border-danger/40 bg-danger/[0.06]" : "border-foreground/10 bg-foreground/[0.03]"}`}>
      <p className={`text-2xl font-semibold ${alarm && value > 0 ? "text-danger" : ""}`}>{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
    </div>
  );
}

export default function AdminOperationsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    const res = await apiFetch("/api/admin/operations", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load live operations");
    setReport(data);
    setError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await fetchReport();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load live operations");
    } finally {
      setLoading(false);
    }
  }, [fetchReport]);

  // First load without a synchronous setState; loading already starts true.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchReport();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load live operations");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    // A supervised pilot is watched, not polled by hand.
    const timer = setInterval(() => {
      void fetchReport().catch(() => undefined);
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [fetchReport]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Live operations</h1>
          <p className="mt-1 text-muted">
            Refreshes every {REFRESH_MS / 1000} seconds. Everything here is recorded state — nothing is
            estimated, and an unknown is shown as unknown.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {loading && !report ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : report ? (
        <>
          <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Active trips" value={report.attention.activeTrips} />
            <Stat label="Awaiting dispatch" value={report.attention.awaitingDispatch} />
            <Stat label="Generals online" value={report.fleet.online} />
            <Stat label="Stale GPS on a trip" value={report.attention.staleGpsOnActiveTrips} alarm />
            <Stat label="Merchants overdue" value={report.attention.merchantsOverdue} alarm />
            <Stat label="Dispatch giving up" value={report.attention.dispatchExhausted} alarm />
          </section>

          {report.fleet.staleGps > 0 && (
            <p className="rounded-xl border border-amber-400/40 bg-amber-400/[0.06] p-4 text-sm text-warning">
              {report.fleet.staleGps} General{report.fleet.staleGps === 1 ? " is" : "s are"} online with stale
              GPS. Dispatch cannot offer them anything, and they probably do not know.
            </p>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Active trips</h2>
            {report.active.length === 0 ? (
              <div className="card-surface p-8 text-center text-muted">Nothing is in progress.</div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {report.active.map((trip) => (
                  <article
                    key={trip.id}
                    className={`rounded-2xl border p-5 ${trip.flags.length ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">
                        {trip.type} · {trip.status.toLowerCase().replace("_", " ")}
                      </h3>
                      <span className="text-sm text-muted">{money(trip.amountCents, trip.currency)}</span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted">{trip.id}</p>
                    <p className="mt-2 text-sm text-muted">
                      {trip.customer || "Customer"}
                      {trip.merchant ? ` · ${trip.merchant}` : ""} · in this state for{" "}
                      {duration(trip.inStateSeconds)}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {trip.pickup || "—"} → {trip.dropoff || "—"}
                    </p>
                    {trip.driver ? (
                      <p className="mt-2 text-sm">
                        {trip.driver.name || "General"} · {trip.driver.vehicle} ·{" "}
                        {trip.driver.gpsFresh ? (
                          <span className="text-primary">
                            GPS {duration(trip.driver.gpsAgeSeconds)} old
                            {trip.driver.accuracyMetres != null ? `, ±${Math.round(trip.driver.accuracyMetres)}m` : ""}
                          </span>
                        ) : (
                          <span className="text-danger">
                            GPS stale — last fix {duration(trip.driver.gpsAgeSeconds)} ago
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="mt-2 text-sm text-danger">No General assigned.</p>
                    )}
                    {trip.fulfillment === "delivery" && !trip.pickupVerified && trip.status !== "ASSIGNED" && (
                      <p className="mt-1 text-sm text-warning">Pickup was never verified.</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Waiting on a merchant</h2>
            {report.awaitingMerchant.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">No paid order is waiting.</div>
            ) : (
              <ul className="space-y-2">
                {report.awaitingMerchant.map((row) => (
                  <li
                    key={row.id}
                    className={`rounded-xl border p-4 text-sm ${row.overdue ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <span className="font-mono text-xs text-muted">{row.id}</span>
                    <p className="mt-1">
                      {row.merchant || "Merchant"} · {money(row.amountCents)} · waiting{" "}
                      {duration(row.waitingSeconds)}
                      {row.overdue ? " — past the response window" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Waiting for a General</h2>
            {report.awaitingDispatch.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">Nothing is waiting for dispatch.</div>
            ) : (
              <ul className="space-y-2">
                {report.awaitingDispatch.map((row) => (
                  <li
                    key={row.id}
                    className={`rounded-xl border p-4 text-sm ${row.exhausted ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
                  >
                    <span className="font-mono text-xs text-muted">{row.id}</span>
                    <p className="mt-1">
                      {row.pickup || "Pickup"} · {money(row.amountCents)} · wave {row.wave} ·{" "}
                      {row.liveOffers} live offer{row.liveOffers === 1 ? "" : "s"} · waiting{" "}
                      {duration(row.waitingSeconds)}
                    </p>
                    {row.exhausted && (
                      <p className="mt-1 text-danger">
                        Out of dispatch budget — the next sweep will cancel this and refund the customer.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Recent activity</h2>
            {report.recentEvents.length === 0 ? (
              <div className="card-surface p-6 text-center text-muted">No lifecycle events recorded yet.</div>
            ) : (
              <ol className="space-y-1 text-sm">
                {report.recentEvents.map((e) => (
                  <li key={e.id} className="flex flex-wrap gap-2 border-b border-foreground/5 py-1.5">
                    <span className="text-muted">{new Date(e.createdAt).toLocaleTimeString("en-ZA")}</span>
                    <span className="font-medium">{e.event.toLowerCase().replace(/_/g, " ")}</span>
                    <span className="text-muted">{e.actorType.toLowerCase()}</span>
                    <span className="font-mono text-xs text-muted">{e.bookingId}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <p className="text-xs text-muted">
            Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. Offers lapse after{" "}
            {report.config.offerTtlSeconds}s; dispatch gives up after {report.config.dispatchMaxSeconds}s;
            merchants are chased after {report.config.merchantResponseSeconds}s.
          </p>
        </>
      ) : null}
    </div>
  );
}
