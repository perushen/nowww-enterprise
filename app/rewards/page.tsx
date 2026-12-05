"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Gift, Loader2, Share2 } from "lucide-react";
import { Button, buttonClassName } from "@/components/ui/button";
import { JourneyMeter } from "@/components/journey/journey-meter";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch, useSession } from "@/lib/store";

/**
 * What you have earned, what it is worth, and when it runs out.
 *
 * The rule this screen follows: nothing appears here without its terms and its
 * date. A balance with no expiry and no explanation is how loyalty programmes
 * quietly stop being worth anything.
 *
 * There are deliberately no countdowns, no "expiring soon!" banners and no
 * streak-at-risk warnings. Urgency someone else manufactured is not information.
 */

type Lot = {
  id: string; kind: string; reason: string;
  grantedCents: number; remainingCents: number;
  expiresAt: string | null; createdAt: string;
};

type HistoryRow = {
  id: string; amountCents: number; kind: string; status: string;
  reason: string; expiresAt: string | null; createdAt: string; bookingId: string | null;
};

type Mission = {
  id: string; title: string; terms: string;
  valueCents: number; progress: number; target: number; complete: boolean;
};

type Rewards = {
  enabled: boolean;
  balance: { availableCents: number; pendingCents: number; reservedCents: number; currency: string; lots: Lot[] };
  history: HistoryRow[];
  tier: { tier: string; label: string; ordersInWindow: number; windowDays: number; nextTier: { label: string; ordersNeeded: number } | null };
  missions: Mission[];
  badges: { id: string; label: string; earned: boolean }[];
  referral: { code: string | null; note: string };
  terms: { version: string; enabled: boolean; lines: string[] };
  redeemMaxPercent: number;
};

const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" }) : null;

export default function RewardsPage() {
  const account=useSession(s=>s.userId);
  return <RewardsView key={account||"guest"} />;
}

function RewardsView() {
  const [data, setData] = useState<Rewards | null>(null);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/rewards", { cache: "no-store" });
    if (res.status === 401) { setSignedOut(true); return; }
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || "Could not load your rewards");
    setData(payload as Rewards);
    setSignedOut(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!cancelled) await load();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load your rewards");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [load]);

  async function claim() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch("/api/rewards/referral", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not record that code");
      setNotice(payload.notice as string);
      setCode("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record that code");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <AppShell>
        <main id="main-content" className="flex min-h-[60vh] items-center justify-center text-muted">
          <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading your rewards" />
        </main>
      </AppShell>
    );
  }

  if (signedOut) {
    return (
      <AppShell>
        <main id="main-content" className="mx-auto w-full max-w-2xl px-4 pb-28 pt-6">
          <div className="card-surface space-y-3 p-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight">Rewards</h1>
            <p className="text-sm text-muted">Sign in to see your rewards.</p>
            <Link href="/auth/sign-in?next=%2Frewards" className={buttonClassName({ size: "sm" })}>Sign in</Link>
          </div>
        </main>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell>
        <main id="main-content" className="mx-auto w-full max-w-2xl px-4 pb-28 pt-6">
          <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">{error}</p>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
    <main id="main-content" className="mx-auto w-full max-w-2xl space-y-5 px-4 pb-28 pt-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Rewards</h1>
        <p className="text-sm text-muted">
          Credit off your next orders. Every reward shows what it is worth and when it expires.
        </p>
      </header>

      {!data.enabled ? (
        <p className="rounded-xl border border-foreground/10 bg-foreground/[0.04] p-4 text-sm text-muted" role="status">
          Rewards are not running in this pilot yet. Nothing is being earned, and nothing here is owed to you.
        </p>
      ) : null}

      <section className="card-surface space-y-3 p-5">
        <p className="text-sm text-muted">Available credit</p>
        <p className="text-4xl font-semibold tracking-tight">{rand(data.balance.availableCents)}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          {data.balance.pendingCents > 0 ? <span>{rand(data.balance.pendingCents)} on hold</span> : null}
          {data.balance.reservedCents > 0 ? <span>{rand(data.balance.reservedCents)} applied to an order</span> : null}
          <span>Covers up to {data.redeemMaxPercent}% of an order</span>
        </div>
      </section>

      {data.balance.lots.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Where it came from</h2>
          <ul className="space-y-2">
            {data.balance.lots.map((lot) => (
              <li key={lot.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm">{lot.reason}</p>
                  <p className="shrink-0 font-semibold">{rand(lot.remainingCents)}</p>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {lot.remainingCents < lot.grantedCents ? `${rand(lot.grantedCents)} granted · ` : ""}
                  {day(lot.expiresAt) ? `Expires ${day(lot.expiresAt)}` : "No expiry"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.enabled && <section className="card-surface space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">{data.tier.label}</h2>
        </div>
        <p className="text-sm text-muted">
          {data.tier.ordersInWindow} completed {data.tier.ordersInWindow === 1 ? "order" : "orders"} in the last{" "}
          {data.tier.windowDays} days.
          {data.tier.nextTier
            ? ` ${data.tier.nextTier.ordersNeeded} more for ${data.tier.nextTier.label}.`
            : " This is the top tier."}
        </p>
        {data.tier.nextTier && <JourneyMeter value={data.tier.ordersInWindow}
          max={data.tier.ordersInWindow+data.tier.nextTier.ordersNeeded}
          label={`Progress to ${data.tier.nextTier.label}`}
          valueText={`${data.tier.nextTier.ordersNeeded} qualifying orders remaining`}/>}
        <p className="text-xs text-muted">
          Tiers count how often you order, not how much you spend.
        </p>
      </section>}

      {data.enabled && data.missions.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Missions</h2>
          {data.missions.map((mission) => (
            <article key={mission.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{mission.title}</p>
                  <p className="mt-0.5 text-xs text-muted">{mission.terms}</p>
                </div>
                <p className="shrink-0 text-sm font-semibold text-primary">
                  {mission.complete ? "Done" : mission.valueCents > 0 ? rand(mission.valueCents) : "—"}
                </p>
              </div>
              <div className="mt-3 space-y-1.5">
                <JourneyMeter value={mission.progress} max={mission.target} label={mission.title}/>
                <p className="text-xs text-muted">{mission.progress} of {mission.target}</p>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      {data.enabled && <section className="card-surface space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">Invite a friend</h2>
        </div>
        {data.referral.code ? (
          <p className="rounded-xl bg-background/50 p-3 font-mono text-lg tracking-widest">{data.referral.code}</p>
        ) : null}
        <p className="text-sm text-muted">{data.referral.note}</p>

        <div className="space-y-2 border-t border-foreground/10 pt-3">
          <label className="block text-sm text-muted" htmlFor="referral-code">Got a code from a friend?</label>
          <div className="flex gap-2">
            <input
              id="referral-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="NW______"
              className="flex-1 rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 font-mono text-sm uppercase outline-none focus:border-primary/40"
            />
            <Button size="sm" disabled={busy || code.trim().length < 6} onClick={() => void claim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Use code
            </Button>
          </div>
        </div>

        {notice ? <p className="text-xs text-primary" role="status">{notice}</p> : null}
        {error ? <p className="text-xs text-danger" role="alert">{error}</p> : null}
      </section>}

      {data.enabled && data.badges.some((badge) => badge.earned) ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Badges</h2>
          <div className="flex flex-wrap gap-2">
            {data.badges.map((badge) => (
              <span
                key={badge.id}
                className={[
                  "rounded-full border px-3 py-1.5 text-xs",
                  badge.earned
                    ? "border-primary/40 bg-primary/[0.08] text-foreground"
                    : "border-foreground/10 text-muted",
                ].join(" ")}
              >
                {badge.label}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted">Badges are recognition only. They are not worth money.</p>
        </section>
      ) : null}

      {data.history.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">History</h2>
          <ul className="divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
            {data.history.map((row) => (
              <li key={row.id} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-sm">{row.reason}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {day(row.createdAt)}
                    {row.status === "PENDING" ? " · on hold" : ""}
                    {row.status === "RESERVED" ? " · applied to an order" : ""}
                    {row.status === "VOIDED" ? " · no longer available" : ""}
                  </p>
                </div>
                <p className={["shrink-0 text-sm font-semibold", row.amountCents < 0 ? "text-muted" : "text-primary"].join(" ")}>
                  {row.amountCents < 0 ? "−" : "+"}
                  {rand(Math.abs(row.amountCents))}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2 rounded-2xl border border-foreground/10 p-5">
        <h2 className="font-semibold">Terms</h2>
        <ul className="space-y-1.5 text-xs text-muted">
          {data.terms.lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <p className="pt-1 font-mono text-[0.65rem] text-muted">{data.terms.version}</p>
      </section>
    </main>
    </AppShell>
  );
}
