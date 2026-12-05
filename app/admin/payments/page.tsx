"use client";

import { CashStaffPanel } from "@/components/pay/cash-staff-panel";
import { CashRehearsalPanel } from "@/components/pay/cash-rehearsal-panel";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";
import { shortId, typeLabel } from "@/components/admin/labels";

type PaymentEvent = {
  id: string;
  provider: string;
  providerEventId: string;
  type: string;
  bookingId: string | null;
  amountCents: number | null;
  currency: string | null;
  status: string;
  detail: string | null;
  receivedAt: string;
  processedAt: string | null;
};

type BookingException = {
  bookingId: string;
  reason: string;
  total?: number;
  currency?: string;
  expectedCents?: number;
  eventCents?: number | null;
  expected?: string;
  event?: string | null;
};

type OwedRefund = {
  bookingId: string;
  type: string;
  amountCents: number;
  currency: string;
  provider: string | null;
  customer: string | null;
  merchant: string | null;
  requestedAt: string;
  requestReason: string | null;
  attempts: number;
  state: "pending" | "failed" | "not_requested";
  lastFailure: { at: string; reason: string | null } | null;
};

type Report = {
  exceptions: number;
  refunds?: OwedRefund[];
  events: { needsReview: PaymentEvent[]; failed: PaymentEvent[]; stuck: PaymentEvent[] };
  bookings: {
    unbackedPayments: BookingException[];
    amountMismatches: BookingException[];
    currencyMismatches: BookingException[];
    unbackedRefunds: BookingException[];
    missingLedger: BookingException[];
    ledgerImbalances: BookingException[];
    centsDrift: BookingException[];
    lineOverruns: BookingException[];
  };
  recent: PaymentEvent[];
  checkedAt: string;
};

const money = (cents: number | null | undefined, currency?: string | null) =>
  cents == null ? "—" : `${(currency || "ZAR").toUpperCase()} ${(cents / 100).toFixed(2)}`;

function EventCard({
  event, note, onNote, busy, onClose,
}: {
  event: PaymentEvent;
  note: string;
  onNote: (value: string) => void;
  busy: string | null;
  onClose: (action: "resolve" | "dismiss") => void;
}) {
  return (
    <article className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 break-all font-semibold">{event.type}</h3>
        <span className="rounded-full border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warning">
          {event.status.replace("_", " ").toLowerCase()}
        </span>
      </div>
      <p className="mt-1 break-all font-mono text-xs text-muted">{event.providerEventId}</p>
      <p className="mt-2 [overflow-wrap:anywhere] text-sm text-muted">
        {money(event.amountCents, event.currency)}
        {event.bookingId ? ` · order ${event.bookingId}` : " · no order"}
      </p>
      <p className="mt-1 text-sm text-muted">
        Received {new Date(event.receivedAt).toLocaleString("en-ZA")}
      </p>
      {event.detail && <p className="mt-2 text-sm">{event.detail}</p>}
      <div className="mt-4 space-y-2">
        <label className="sr-only" htmlFor={`note-${event.id}`}>
          What was done about this
        </label>
        <input
          id={`note-${event.id}`}
          value={note}
          onChange={(e) => onNote(e.target.value)}
          placeholder="What was done — required"
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        />
        <div className="flex gap-2">
          <Button size="sm" disabled={busy !== null} onClick={() => onClose("resolve")}>
            {busy === event.id + "resolve" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Resolved
          </Button>
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => onClose("dismiss")}>
            No action needed
          </Button>
        </div>
      </div>
    </article>
  );
}

/**
 * Cancelled orders still holding the customer's money. Read-only: the recovery
 * sweep retries these on its own; this only makes the queue visible.
 */
function RefundsOwed({ items }: { items: OwedRefund[] }) {
  return (
    <section className="space-y-3" aria-labelledby="refunds-owed">
      <h2 id="refunds-owed" className="text-lg font-semibold">Refunds not yet confirmed</h2>
      <p className="text-sm text-muted">
        Cancelled orders that are still marked paid: a refund was asked for and the provider has not confirmed it.
        The recovery sweep retries these on its own — this list is for knowing who is still owed money.
      </p>
      {items.length === 0 ? (
        <div className="card-surface p-6 text-center text-muted">Every requested refund has been confirmed.</div>
      ) : (
        <ul className="space-y-2">
          {items.map((r) => (
            <li
              key={r.bookingId}
              className={`rounded-xl border p-4 text-sm ${r.state === "failed" ? "border-danger/40 bg-danger/[0.05]" : "border-foreground/10 bg-foreground/[0.03]"}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {typeLabel(r.type)} · <span className="font-mono text-xs">#{shortId(r.bookingId)}</span>
                  {r.merchant ? ` · ${r.merchant}` : ""}
                  {r.customer ? ` · ${r.customer}` : ""}
                </p>
                <span className="font-medium">{money(r.amountCents, r.currency)}</span>
              </div>
              <p className="mt-1 text-muted">
                {r.state === "failed" ? "Refund failed" : r.state === "not_requested" ? "Cancelled and paid, no refund requested" : "Refund requested, not confirmed"}
                {r.requestReason ? ` · after ${r.requestReason}` : ""} · asked{" "}
                {new Date(r.requestedAt).toLocaleString("en-ZA")}
                {r.attempts > 1 ? ` · ${r.attempts} attempts` : ""}
                {r.provider ? ` · ${r.provider}` : ""}
              </p>
              {r.lastFailure && (
                <p className="mt-1 text-danger">
                  Last failure {new Date(r.lastFailure.at).toLocaleString("en-ZA")}:{" "}
                  {r.lastFailure.reason ?? "no reason recorded"}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExceptionList({ title, items }: { title: string; items: BookingException[] }) {
  if (!items.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={item.bookingId + i} className="rounded-xl border border-foreground/10 bg-foreground/[0.03] p-4 text-sm">
            <span className="break-all font-mono text-xs text-muted">{item.bookingId}</span>
            <p className="mt-1">{item.reason}</p>
            {item.expectedCents != null && (
              <p className="mt-1 text-muted">
                Order {money(item.expectedCents)} · event {money(item.eventCents)}
              </p>
            )}
            {item.expected && (
              <p className="mt-1 text-muted">
                Order {item.expected.toUpperCase()} · event {(item.event || "").toUpperCase()}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function AdminPaymentsPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const fetchReport = useCallback(async () => {
    const res = await apiFetch("/api/admin/payments", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load reconciliation");
    setReport(data);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await fetchReport();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load reconciliation");
    } finally {
      setLoading(false);
    }
  }, [fetchReport]);

  // First load runs without a synchronous setState; loading already starts true.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchReport();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load reconciliation");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchReport]);

  async function close(id: string, action: "resolve" | "dismiss") {
    setBusy(id + action);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, note: notes[id] || "" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "The exception was not closed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The exception was not closed");
    } finally {
      setBusy(null);
    }
  }

  const events = report ? [...report.events.needsReview, ...report.events.failed, ...report.events.stuck] : [];

  return (
    <div className="min-w-0 space-y-6">
      <CashStaffPanel role="ADMIN" />
      <CashRehearsalPanel role="ADMIN" />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payments</h1>
          <p className="mt-1 text-muted">
            {report
              ? report.exceptions === 0
                ? "No payment exceptions. Provider events and order state agree."
                : `${report.exceptions} exception${report.exceptions === 1 ? "" : "s"} need attention.`
              : "Reconciling provider events against order state."}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : report ? (
        <>
          {events.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Provider events needing a decision</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {events.map((e) => (
                  <EventCard
                    key={e.id}
                    event={e}
                    note={notes[e.id] ?? ""}
                    onNote={(value) => setNotes((n) => ({ ...n, [e.id]: value }))}
                    busy={busy}
                    onClose={(action) => void close(e.id, action)}
                  />
                ))}
              </div>
            </section>
          )}

          <RefundsOwed items={report.refunds ?? []} />

          <ExceptionList title="Paid with no provider event" items={report.bookings.unbackedPayments} />
          <ExceptionList title="Paid with no ledger entries" items={report.bookings.missingLedger} />
          <ExceptionList title="Ledger does not balance" items={report.bookings.ledgerImbalances} />
          <ExceptionList title="Amount disagreement" items={report.bookings.amountMismatches} />
          <ExceptionList title="Minor-unit drift" items={report.bookings.centsDrift} />
          <ExceptionList title="Order lines exceed the order" items={report.bookings.lineOverruns} />
          <ExceptionList title="Currency disagreement" items={report.bookings.currencyMismatches} />
          <ExceptionList title="Refunded with no refund event" items={report.bookings.unbackedRefunds} />

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Recent provider events</h2>
            {report.recent.length === 0 ? (
              <div className="card-surface p-8 text-center text-muted">
                No provider events recorded yet. A Stripe TEST checkout will create the first one.
              </div>
            ) : (
              <>
                <ul aria-label="Recent provider events" className="min-w-0 space-y-2 lg:hidden">
                  {report.recent.map((e) => (
                    <li key={e.id} className="min-w-0 rounded-xl border border-foreground/10 p-3 text-sm [overflow-wrap:anywhere]">
                      <p className="flex flex-wrap items-baseline justify-between gap-2 font-medium">
                        <span>{e.type}</span>
                        <span>{money(e.amountCents, e.currency)}</span>
                      </p>
                      <p className="mt-1 text-xs text-muted">{new Date(e.receivedAt).toLocaleString("en-ZA")} · {e.status.replace("_", " ").toLowerCase()}</p>
                      <p className="mt-1 font-mono text-xs text-muted">Order {e.bookingId || "—"}</p>
                    </li>
                  ))}
                </ul>
                <div className="hidden min-w-0 max-w-full overflow-x-auto lg:block">
                  <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Received</th>
                      <th className="py-2 pr-4 font-medium">Type</th>
                      <th className="py-2 pr-4 font-medium">Order</th>
                      <th className="py-2 pr-4 font-medium">Amount</th>
                      <th className="py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.recent.map((e) => (
                      <tr key={e.id} className="border-t border-foreground/10">
                        <td className="py-2 pr-4 text-muted">{new Date(e.receivedAt).toLocaleString("en-ZA")}</td>
                        <td className="py-2 pr-4">{e.type}</td>
                        <td className="py-2 pr-4 font-mono text-xs text-muted">{e.bookingId || "—"}</td>
                        <td className="py-2 pr-4">{money(e.amountCents, e.currency)}</td>
                        <td className="py-2">{e.status.replace("_", " ").toLowerCase()}</td>
                      </tr>
                    ))}
                  </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <p className="text-xs text-muted">
            Checked {new Date(report.checkedAt).toLocaleString("en-ZA")}. Orders paid before the ledger
            existed have no entries and are listed here; that is expected, not a fault in the payment.
            Partial refunds are never split automatically — they stay in the queue above until a person
            decides how to allocate them.
          </p>
        </>
      ) : null}
    </div>
  );
}
