"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type AuditEvent = {
  id: string;
  bookingId: string;
  event: string;
  actorType: string;
  actorId: string | null;
  previousState: string | null;
  nextState: string | null;
  metadata: unknown;
  createdAt: string;
};

type Report = {
  events: AuditEvent[];
  counts: Array<{ event: string; count: number }>;
  coverage: { auditableOrders: number; ordersWithHistory: number; ordersWithoutHistory: number };
  checkedAt: string;
};

const ACTOR_TONE: Record<string, string> = {
  CUSTOMER: "border-primary/40 text-primary",
  MERCHANT: "border-amber-400/40 text-warning",
  DRIVER: "border-sky-400/40 text-sky-400",
  OPERATOR: "border-foreground/25 text-foreground",
  SYSTEM: "border-foreground/15 text-muted",
  PROVIDER: "border-foreground/15 text-muted",
};

function summarise(metadata: unknown) {
  if (!metadata || typeof metadata !== "object") return null;
  const entries = Object.entries(metadata as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .slice(0, 4);
  if (!entries.length) return null;
  return entries.map(([k, v]) => `${k}: ${String(v)}`).join(" · ");
}

export default function AdminAuditPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState("");
  const [query, setQuery] = useState("");

  const fetchReport = useCallback(async (filter: string) => {
    const url = filter
      ? `/api/admin/audit?bookingId=${encodeURIComponent(filter)}`
      : "/api/admin/audit";
    const res = await apiFetch(url, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load the audit trail");
    setReport(data);
  }, []);

  const load = useCallback(
    async (filter: string) => {
      setLoading(true);
      setError(null);
      try {
        await fetchReport(filter);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load the audit trail");
      } finally {
        setLoading(false);
      }
    },
    [fetchReport],
  );

  // The first load runs without a synchronous setState; loading starts true.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchReport("");
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load the audit trail");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchReport]);

  const gap = report?.coverage.ordersWithoutHistory ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Audit</h1>
          <p className="mt-1 text-muted">
            Append-only record of who moved an order, when, and from what state. Nothing edits or
            deletes these entries.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load(query)}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(bookingId.trim());
          void load(bookingId.trim());
        }}
      >
        <label className="sr-only" htmlFor="booking-filter">
          Order reference
        </label>
        <input
          id="booking-filter"
          value={bookingId}
          onChange={(e) => setBookingId(e.target.value)}
          placeholder="Filter by order reference"
          className="min-w-[16rem] flex-1 rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        />
        <Button size="sm" type="submit">
          <Search className="h-4 w-4" />
          Search
        </Button>
        {query && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              setBookingId("");
              setQuery("");
              void load("");
            }}
          >
            Clear
          </Button>
        )}
      </form>

      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : report ? (
        <>
          <section className="card-surface p-5">
            <h2 className="text-lg font-semibold">Coverage</h2>
            <p className="mt-2 text-sm text-muted">
              {report.coverage.ordersWithHistory} of {report.coverage.auditableOrders} paid or completed
              orders have a trail.
              {gap > 0
                ? ` ${gap} do not — orders that predate the audit trail will appear here, but a new gap means an audit write failed.`
                : " Every auditable order is covered."}
            </p>
            {report.counts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {report.counts.map((c) => (
                  <span
                    key={c.event}
                    className="rounded-full border border-foreground/10 bg-background/40 px-2.5 py-0.5 text-xs text-muted"
                  >
                    {c.event.toLowerCase().replace(/_/g, " ")} · {c.count}
                  </span>
                ))}
              </div>
            )}
          </section>

          {report.events.length === 0 ? (
            <div className="card-surface p-10 text-center text-muted">
              {query
                ? "No events recorded for that order."
                : "No events recorded yet. The next order will start the trail."}
            </div>
          ) : (
            <ol className="space-y-2">
              {report.events.map((e) => {
                const detail = summarise(e.metadata);
                return (
                  <li
                    key={e.id}
                    className="rounded-xl border border-foreground/10 bg-foreground/[0.03] p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{e.event.toLowerCase().replace(/_/g, " ")}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                          ACTOR_TONE[e.actorType] || "border-foreground/15 text-muted"
                        }`}
                      >
                        {e.actorType.toLowerCase()}
                      </span>
                      {e.previousState && e.nextState && e.previousState !== e.nextState && (
                        <span className="text-xs text-muted">
                          {e.previousState.toLowerCase()} → {e.nextState.toLowerCase()}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted">{e.bookingId}</p>
                    <p className="mt-1 text-xs text-muted">
                      {new Date(e.createdAt).toLocaleString("en-ZA")}
                      {e.actorId ? ` · ${e.actorId}` : ""}
                    </p>
                    {detail && <p className="mt-2 text-sm text-muted">{detail}</p>}
                  </li>
                );
              })}
            </ol>
          )}

          <p className="text-xs text-muted">
            Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. Handover codes and payment
            secrets are never written to this trail.
          </p>
        </>
      ) : null}
    </div>
  );
}
