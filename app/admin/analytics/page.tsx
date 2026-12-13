"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Rate = { value: number | null; numerator: number; denominator: number; note?: string };

type Report = {
  window: { since: string; days: number };
  people: {
    registrations: number; byRole: Record<string, number>;
    merchantsApproved: number; merchantsAwaiting: number;
    driversApproved: number; driversAwaiting: number; driversActiveLast24h: number;
  };
  funnel: Record<string, Rate | number> & { orderRequests: number; paidOrders: number };
  dispatch: {
    openedCount: number; assignedCount: number;
    medianSecondsToAssign: number | null; measuredFrom: number;
    offers: Record<string, number>;
  };
  money: {
    currency: string; grossCents: number; merchandiseCents: number;
    transportHeldCents: number; driverEarningsCents: number;
    platformRevenueCents: number; refundedCents: number; note?: string;
  };
  support: { total: number; bySeverity: Record<string, number> };
  checkedAt: string;
};

const FUNNEL_LABELS: Record<string, string> = {
  paymentConversion: "Requests that were paid",
  merchantAcceptance: "Paid orders a merchant started",
  dispatchSuccess: "Dispatches that found an Admiral",
  deliveryCompletion: "Deliveries completed",
  rideCompletion: "Rides completed",
  cancellation: "Orders cancelled",
  refund: "Paid orders refunded",
};

const money = (cents: number, currency: string) => `${currency} ${(cents / 100).toFixed(2)}`;

function RateRow({ label, rate }: { label: string; rate: Rate }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground/5 py-2">
      <span className="text-sm">{label}</span>
      {rate.value === null ? (
        // An unknown is shown as unknown. A percentage over three orders is not
        // a measurement, and printing one is how a pilot fools itself.
        <span className="text-sm text-muted">
          {rate.numerator}/{rate.denominator}
          {rate.note ? ` — ${rate.note}` : ""}
        </span>
      ) : (
        <span className="text-sm font-semibold">
          {rate.value}% <span className="font-normal text-muted">({rate.numerator}/{rate.denominator})</span>
        </span>
      )}
    </li>
  );
}

export default function AdminAnalyticsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    const res = await apiFetch("/api/admin/analytics", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load analytics");
    setReport(data);
    setError(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await fetchReport();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load analytics");
    } finally {
      setLoading(false);
    }
  }, [fetchReport]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchReport();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load analytics");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchReport]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Analytics</h1>
          <p className="mt-1 text-muted">
            {report
              ? `Last ${report.window.days} days. Every figure is computed from records; where there is not enough data the answer is shown as unknown.`
              : "Computing from records"}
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
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Registrations", report.people.registrations],
              ["Merchants approved", report.people.merchantsApproved],
              ["Admirals approved", report.people.driversApproved],
              ["Admirals active (24h)", report.people.driversActiveLast24h],
              ["Order requests", report.funnel.orderRequests],
              ["Paid orders", report.funnel.paidOrders],
              ["Awaiting approval", report.people.merchantsAwaiting + report.people.driversAwaiting],
              ["Support cases", report.support.total],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4">
                <p className="text-2xl font-semibold">{String(value)}</p>
                <p className="mt-1 text-xs text-muted">{label}</p>
              </div>
            ))}
          </section>

          <section className="card-surface p-5">
            <h2 className="text-lg font-semibold">Funnel</h2>
            <ul className="mt-2">
              {Object.entries(FUNNEL_LABELS).map(([key, label]) => {
                const value = report.funnel[key];
                if (!value || typeof value === "number") return null;
                return <RateRow key={key} label={label} rate={value} />;
              })}
            </ul>
          </section>

          <section className="card-surface p-5">
            <h2 className="text-lg font-semibold">Dispatch</h2>
            <p className="mt-2 text-sm text-muted">
              {report.dispatch.openedCount} dispatched, {report.dispatch.assignedCount} taken.
              {report.dispatch.medianSecondsToAssign === null
                ? " No job has been taken yet, so there is no median to report."
                : ` Median ${report.dispatch.medianSecondsToAssign}s to assign, measured across ${report.dispatch.measuredFrom} job${report.dispatch.measuredFrom === 1 ? "" : "s"}.`}
            </p>
            {Object.keys(report.dispatch.offers).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {Object.entries(report.dispatch.offers).map(([status, count]) => (
                  <span key={status} className="rounded-full border border-foreground/10 bg-background/40 px-2.5 py-0.5 text-xs text-muted">
                    {status.toLowerCase()} · {count}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="card-surface p-5">
            <h2 className="text-lg font-semibold">Money</h2>
            {report.money.note ? (
              <p className="mt-2 text-sm text-muted">{report.money.note}</p>
            ) : (
              <ul className="mt-2">
                {[
                  ["Gross taken from customers", report.money.grossCents],
                  ["Owed to merchants", report.money.merchandiseCents],
                  ["Transport held", report.money.transportHeldCents],
                  ["Admiral earnings", report.money.driverEarningsCents],
                  ["Platform revenue", report.money.platformRevenueCents],
                  ["Refunded", report.money.refundedCents],
                ].map(([label, cents]) => (
                  <li key={String(label)} className="flex items-baseline justify-between border-b border-foreground/5 py-2 text-sm">
                    <span>{label}</span>
                    <span className="font-semibold">{money(Number(cents), report.money.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="text-xs text-muted">
            Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. A rate needs at least five
            observations before it is reported as a percentage. Money is read from the ledger, so orders
            paid before the ledger existed are not counted.
          </p>
        </>
      ) : null}
    </div>
  );
}
