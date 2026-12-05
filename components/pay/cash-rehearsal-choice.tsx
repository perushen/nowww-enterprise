"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch, reachFetch } from "@/lib/store";

const cashFetch = process.env.NEXT_PUBLIC_SUPABASE_URL ? reachFetch : apiFetch;

export function CashRehearsalChoice({ bookingId, cardBusy, onSelected }: {
  bookingId: string; cardBusy: boolean; onSelected: () => void;
}) {
  const [option, setOption] = useState<{ amountCents: number; selected: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    cashFetch("/api/checkout/cash?bookingId=" + encodeURIComponent(bookingId), { signal: controller.signal, cache: "no-store" })
      .then(async r => r.ok ? r.json() : null)
      .then(d => {
        if (!controller.signal.aborted && d?.available === true && d?.testOnly === true && Number.isSafeInteger(d.amountCents)) {
          setOption({ amountCents: d.amountCents, selected: d.selected === true });
          if (d.selected === true) onSelected();
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [bookingId, onSelected]);

  async function confirm() {
    if (!option || option.selected || busy || cardBusy) return;
    setBusy(true);
    setError("");
    try {
      const res = await cashFetch("/api/checkout/cash", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, reviewedCents: option.amountCents, confirmed: true }) });
      const reply = await res.json();
      if (!res.ok || reply.selected !== true || reply.testOnly !== true) throw new Error(reply.error || "Cash choice could not be confirmed.");
      setOption({ ...option, selected: true });
      onSelected();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We couldn't confirm the cash choice. Refresh before trying again.");
    } finally { setBusy(false); }
  }

  if (!option) return null;
  const amount = "R" + (option.amountCents / 100).toFixed(2);
  return <section className="space-y-2 rounded-xl border border-border p-3" aria-label="Cash on delivery rehearsal">
    <p className="text-sm font-semibold">Cash on delivery · test only</p>
    <p className="text-xs text-muted">{amount} exact cash. This rehearsal collects no money and sends no General.</p>
    {option.selected ? <p role="status" className="text-sm">Cash selected. This order is still unpaid.</p>
      : <Button type="button" variant="outline" className="w-full" disabled={busy || cardBusy} onClick={() => void confirm()}>{busy ? "Confirming…" : "Select cash on delivery"}</Button>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </section>;
}
