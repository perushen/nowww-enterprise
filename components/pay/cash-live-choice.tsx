"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { CashReview } from "@/lib/cash-live/policy";

const zar = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
const rand = (cents: number) => zar.format(cents / 100);
type State = { kind: "loading" } | { kind: "hidden" } | { kind: "failed" } |
  { kind: "review"; review: CashReview } | { kind: "selected"; amountCents: number };
type Block = "checking" | "reviewing" | "selected" | null;

export function CashLiveChoice({ bookingId, cardBusy, onBlockCard }: {
  bookingId: string; cardBusy: boolean; onBlockCard: (reason: Block) => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    onBlockCard("checking");
    fetch(`/api/checkout/cash-live?bookingId=${encodeURIComponent(bookingId)}`, { cache: "no-store", signal: abort.signal })
      .then(async response => {
        if (abort.signal.aborted) return;
        if (response.status === 404) { setState({ kind: "hidden" }); onBlockCard(null); return; }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (abort.signal.aborted) return;
        if (data.selected === true && Number.isSafeInteger(data.amountCents) && data.amountCents > 0) {
          setState({ kind: "selected", amountCents: data.amountCents }); onBlockCard("selected"); return;
        }
        const r = data.review as CashReview | undefined;
        if (!r || r.bookingId !== bookingId || r.currency !== "zar" ||
            ![r.goodsCents, r.deliveryCents, r.totalCents].every(n => Number.isSafeInteger(n) && n > 0) ||
            r.goodsCents + r.deliveryCents !== r.totalCents) throw new Error();
        setState({ kind: "review", review: r }); onBlockCard(null);
      })
      .catch(() => { if (!abort.signal.aborted) { setState({ kind: "failed" }); onBlockCard("checking"); } });
    return () => abort.abort();
  }, [bookingId, onBlockCard, retry]);

  async function submit() {
    if (state.kind !== "review" || !confirm || submitting || cardBusy) return;
    const { review } = state;
    setSubmitting(true); setError(""); onBlockCard("reviewing");
    try {
      const response = await fetch("/api/checkout/cash-live", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...review, confirmed: true }) });
      const data = await response.json();
      if (!response.ok) {
        setConfirm(false);
        if ([400, 409].includes(response.status)) {
          setError(data.error || "Review the updated order before choosing cash.");
          setState({ kind: "loading" });
          setRetry(n => n + 1);
          return;
        }
        throw new Error();
      }
      if (data.selected !== true || data.paymentStatus !== "UNPAID" || data.totalCents !== review.totalCents ||
          data.bookingId !== bookingId || data.reviewId !== review.reviewId) throw new Error();
      setState({ kind: "selected", amountCents: review.totalCents });
      onBlockCard("selected");
    } catch {
      setConfirm(false);
      setState({ kind: "failed" });
      onBlockCard("checking");
    } finally {
      setSubmitting(false);
    }
  }

  if (state.kind === "hidden") return error ? <p role="alert" className="text-sm text-danger">{error}</p> : null;
  if (state.kind === "loading") return <p role="status" className="text-sm text-muted">Checking cash on delivery…</p>;
  if (state.kind === "failed") return <div className="space-y-2">
    <p role="alert" className="text-sm">We couldn’t verify the payment choice. Check its status before choosing another method.</p>
    <Button type="button" variant="outline" onClick={() => { setError(""); setState({ kind: "loading" }); setRetry(n => n + 1); }}>Check payment status</Button>
  </div>;
  if (state.kind === "selected") return <div role="status" className="rounded-xl border border-foreground/10 p-4">
    <p className="font-medium">Cash selected · {rand(state.amountCents)} due on delivery</p>
    <p className="text-sm text-muted">Nothing has been collected. Track this order for store confirmation and delivery updates.</p>
  </div>;
  return <section aria-label="Cash on delivery" className="space-y-3 rounded-xl border border-foreground/10 p-4">
    <div><p className="font-medium">Cash on delivery</p><p className="text-sm text-muted">Cash is collected at your door, not now.</p></div>
    <dl className="space-y-1 text-sm">
      <div className="flex justify-between"><dt>Groceries</dt><dd>{rand(state.review.goodsCents)}</dd></div>
      <div className="flex justify-between"><dt>Delivery</dt><dd>{rand(state.review.deliveryCents)}</dd></div>
      <div className="flex justify-between font-medium"><dt>Cash due on delivery</dt><dd>{rand(state.review.totalCents)}</dd></div>
    </dl>
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" checked={confirm} disabled={submitting || cardBusy} onChange={e => setConfirm(e.target.checked)} />
      I agree to pay {rand(state.review.totalCents)} in cash at delivery.
    </label>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <Button type="button" variant="outline" className="w-full" disabled={!confirm || submitting || cardBusy} onClick={() => void submit()}>
      {submitting ? "Confirming cash…" : "Confirm cash on delivery"}
    </Button>
  </section>;
}
