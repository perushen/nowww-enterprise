"use client";
import Link from "next/link";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

/**
 * What the platform is giving away, and the referrals waiting on a person.
 *
 * The number that matters is the outstanding liability: credit granted and not yet
 * spent is money owed, not marketing already paid for. A rewards programme nobody
 * can see the running cost of is one that eventually surprises somebody.
 */

type Held = {
  id: string; code: string; status: string; createdAt: string;
  qualifiedAt: string | null; qualifiedBookingId: string | null;
  heldForReview:boolean; approvalState:string;
  riskFlags: { flags?: string[]; velocity?: number } | null;
  referrer: { id: string; name: string; email: string };
  referee: { id: string; name: string; email: string };
};

type Data = {
  config: Record<string, number | boolean>;
  terms: { version: string; enabled: boolean; lines: string[] };
  window: { days: number; since: string };
  granted: { cents: number; entries: number };
  redeemed: { cents: number; entries: number };
  clawedBack: { cents: number; entries: number };
  onHold: { cents: number; entries: number };
  outstandingLiabilityCents: number;
  heldReferrals: Held[];
};

const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;

const APPROVAL_LABEL:Record<string,string>={REWARDS_OFF:"Rewards are disabled",AWAITING_ORDER:"Awaiting verified completion",PAYMENT_REVIEW:"Payment evidence requires review",PLAN_REVIEW:"Historical reward plan requires reconciliation",HOLD_ACTIVE:"Refund hold is active",READY:"Eligible for operator review",AUTOMATIC_REVIEW:"Awaiting automatic release verification"};

const FLAG_LABEL: Record<string, string> = {
  SHARED_DEVICE: "Both accounts have used the same handset",
  VELOCITY: "More referrals than the window allows",
  SAME_ACCOUNT: "Same account",
  REFERRER_UNKNOWN: "Referrer not found",
};

export default function AdminRewardsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/admin/rewards", { cache: "no-store" });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || "Could not load rewards");
    setData(payload as Data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!cancelled) await load();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load rewards");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [load]);

  async function decide(referralId: string, approve: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/admin/rewards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "referral", referralId, approve, reason: reason[referralId] ?? "" }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not apply that decision");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not apply that decision");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="flex justify-center py-16 text-muted"><Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" /></div>;
  }
  if (!data) {
    return <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">{error}</p>;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Rewards</h1>
        <Link href="/admin/reward-credit-review" className="inline-block text-sm underline">Review a customer’s credit</Link>
        <p className="text-sm text-muted">
          {data.config.enabled
            ? `Running. Figures cover the last ${data.window.days} days.`
            : "Not running. Nothing is being earned; the rates below are a plan, not a policy."}
        </p>
      </header>

      {!data.config.approved ? (
        <p className="rounded-xl border border-foreground/10 bg-foreground/[0.04] p-4 text-sm text-muted" role="status">
          None of these rates are approved commercial policy. They are configuration with safe defaults of zero.
        </p>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-xs text-muted">Outstanding liability</p>
          <p className="mt-1 text-2xl font-semibold">{rand(data.outstandingLiabilityCents)}</p>
          <p className="mt-1 text-xs text-muted">Recorded ledger balance · not a verified payable total</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs text-muted">Granted</p>
          <p className="mt-1 text-2xl font-semibold">{rand(data.granted.cents)}</p>
          <p className="mt-1 text-xs text-muted">{data.granted.entries} rewards · {data.window.days} days</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs text-muted">Redeemed</p>
          <p className="mt-1 text-2xl font-semibold">{rand(data.redeemed.cents)}</p>
          <p className="mt-1 text-xs text-muted">{data.redeemed.entries} orders · {data.window.days} days</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs text-muted">Taken back</p>
          <p className="mt-1 text-2xl font-semibold">{rand(data.clawedBack.cents)}</p>
          <p className="mt-1 text-xs text-muted">After refunds · {data.window.days} days</p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Referrals awaiting verification</h2>
        <p className="text-sm text-muted">
          No referral releases without a matched completed order, an expired hold and exact credit records. {rand(data.onHold.cents)} is on hold across {data.onHold.entries} rewards.
        </p>

        {data.heldReferrals.length === 0 ? (
          <div className="card-surface p-8 text-center text-muted">Nothing is waiting.</div>
        ) : (
          data.heldReferrals.map((row) => (
            <article key={row.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {row.referrer.name} → {row.referee.name}
                </p>
                <span className="font-mono text-xs text-muted">{row.code}</span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {row.referrer.email} → {row.referee.email} · {row.status.toLowerCase()}
                {row.qualifiedAt ? ` · qualified ${new Date(row.qualifiedAt).toLocaleDateString("en-ZA")}` : " · no qualifying order yet"}
              </p>

              <ul className="mt-3 space-y-1">
                {(row.riskFlags?.flags ?? []).map((flag) => (
                  <li key={flag} className="text-sm text-danger">{FLAG_LABEL[flag] ?? flag}</li>
                ))}
                {row.riskFlags?.velocity !== undefined ? (
                  <li className="text-xs text-muted">{row.riskFlags.velocity} paid referrals in the window</li>
                ) : null}
              </ul>
              <p className="mt-2 text-xs text-muted">
                These are signals, not verdicts. Families share phones and phones get sold.
              </p>

              <p className="mt-3 text-sm text-muted" role="status">{APPROVAL_LABEL[row.approvalState]??"Verification unavailable"}</p>
              <label className="mt-3 block text-sm text-muted" htmlFor={`reason-${row.id}`}>
                Reason (the customer sees this)
              </label>
              <textarea
                id={`reason-${row.id}`}
                rows={2}
                value={reason[row.id] ?? ""}
                onChange={(e) => setReason((current) => ({ ...current, [row.id]: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
              />
              <div className="mt-2 flex gap-2">
                <Button size="sm" disabled={busy || !row.heldForReview || row.approvalState!=="READY" || (reason[row.id] ?? "").trim().length < 5} onClick={() => void decide(row.id, true)}>
                  Approve release
                </Button>
                <Button size="sm" variant="outline" disabled={busy || !row.heldForReview || (reason[row.id] ?? "").trim().length < 5} onClick={() => void decide(row.id, false)}>
                  Refuse
                </Button>
              </div>
            </article>
          ))
        )}
      </section>

      {error ? <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">{error}</p> : null}

      <section className="space-y-2 rounded-2xl border border-foreground/10 p-5">
        <h2 className="font-semibold">Published terms</h2>
        <ul className="space-y-1.5 text-sm text-muted">
          {data.terms.lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="pt-1 font-mono text-xs text-muted">{data.terms.version}</p>
      </section>
    </div>
  );
}
