"use client";

import { apiFetch } from "@/lib/store";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Applying reward credit before paying.
 *
 * Deliberately shown before the payment button rather than inside it: someone
 * should see what they are about to be charged and what covered the rest, not
 * discover a discount on a provider's page.
 *
 * It renders nothing at all when there is nothing to offer — no empty "R0.00
 * credit" row, which is how a feature nobody is using still manages to clutter a
 * checkout.
 */

type Snapshot = {
  enabled: boolean;
  totalCents: number;
  creditAppliedCents: number;
  amountDueCents: number;
  availableCents: number;
  maxApplicableCents: number;
  maxRedeemPercent: number;
  canApply: boolean;
};

const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;

export function CreditPanel({ bookingId, onChange }: { bookingId: string; onChange?: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch(`/api/rewards/redeem?bookingId=${encodeURIComponent(bookingId)}`, { cache: "no-store" });
    if (!res.ok) return;
    setSnapshot((await res.json()) as Snapshot);
  }, [bookingId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!cancelled) await load().catch(() => undefined);
    })();
    return () => { cancelled = true; };
  }, [load]);

  async function apply(creditCents: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/rewards/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, creditCents }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not apply your credit");
      await load();
      onChange?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not apply your credit");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/rewards/redeem?bookingId=${encodeURIComponent(bookingId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not remove your credit");
      await load();
      onChange?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove your credit");
    } finally {
      setBusy(false);
    }
  }

  // Nothing to say: no rewards, no credit, or an order credit cannot be used on.
  if (!snapshot?.enabled) return null;
  if (!snapshot.creditAppliedCents && !snapshot.canApply) return null;

  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/[0.05] p-4">
      <div className="flex items-center gap-2">
        <Wallet className="h-4 w-4 text-primary" aria-hidden="true" />
        <p className="font-semibold">Reward credit</p>
      </div>

      {snapshot.creditAppliedCents > 0 ? (
        <>
          <p className="mt-2 text-sm">
            {rand(snapshot.creditAppliedCents)} of credit is covering part of this order.
          </p>
          <p className="mt-1 text-sm text-muted">
            {rand(snapshot.totalCents)} order · {rand(snapshot.amountDueCents)} to pay
          </p>
          <Button variant="ghost" size="sm" className="mt-2" disabled={busy} onClick={() => void remove()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Use card for the whole order instead
          </Button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm">
            You have {rand(snapshot.availableCents)}. Up to {rand(snapshot.maxApplicableCents)} can go towards this
            order.
          </p>
          <p className="mt-1 text-xs text-muted">
            Credit can cover up to {snapshot.maxRedeemPercent}% of an order; the rest is paid normally.
          </p>
          <Button size="sm" className="mt-2" disabled={busy} onClick={() => void apply(snapshot.maxApplicableCents)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Use {rand(snapshot.maxApplicableCents)} credit
          </Button>
        </>
      )}

      {error ? <p className="mt-2 text-xs text-danger" role="alert">{error}</p> : null}
    </div>
  );
}
