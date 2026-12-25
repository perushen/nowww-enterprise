"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Gift, Loader2, Share2 } from "lucide-react";
import { Button, buttonClassName } from "@/components/ui/button";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch,useSession } from "@/lib/store";
import {matchesRewardSummary} from "@/lib/rewards/receipt";
import {isDirectOrderJson} from "@/lib/customer-order-status";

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
  expiresAt: string | null; createdAt: string;reviewReason:string|null;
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
  historyReviewRequired: boolean;
  balance: { availableCents: number; pendingCents: number; reservedCents: number; reviewCents:number;reviewReservedCents:number;reviewLotCount:number; currency: string; lots: Lot[] };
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
  const owner=useSession(state=>state.userId);
  return <AccountRewards key={owner} owner={owner}/>;
}
function AccountRewards({owner}:{owner:string}) {
  const [data, setData] = useState<Rewards | null>(null);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const revision=useRef(0);
  const invalidate=useCallback(()=>{revision.current++;},[]);
  const load = useCallback(async () => {
    const run=++revision.current;
    const current=()=>run===revision.current&&useSession.getState().userId===owner;
    setData(null);setError(null);setLoading(true);
    try{
      if(!owner){if(current())setSignedOut(true);return;}
      const path="/api/rewards",res=await apiFetch(path,{cache:"no-store",redirect:"error"});
      if(!current())return;
      if(res.status===401){setSignedOut(true);return;}
      if(!isDirectOrderJson(res,new URL(path,window.location.origin).href))throw new Error("Could not verify your rewards. Refresh before trying again.");
      const payload=await res.json();
      if(!current())return;
      if(!matchesRewardSummary(payload,{ownerId:owner})||!Array.isArray((payload as unknown as Rewards).balance.lots)||
        !Array.isArray((payload as unknown as Rewards).history)||!Array.isArray((payload as unknown as Rewards).missions)||
        !Array.isArray((payload as unknown as Rewards).badges))throw new Error("Could not verify your rewards. Refresh before trying again.");
      setData(payload as unknown as Rewards);setSignedOut(false);
    }catch(e){if(current()){setData(null);setError(e instanceof Error?e.message:"Could not load your rewards");}}
    finally{if(current())setLoading(false);}
  },[owner]);

  useEffect(()=>{
    const timer=window.setTimeout(()=>void load(),0);
    const unsubscribe=useSession.subscribe((state,previous)=>{
      if(state.userId!==previous.userId){revision.current++;setData(null);setBusy(false);setNotice(null);setCode("");setSignedOut(!state.userId);
        if(state.userId===owner)void load();}
    });
    return()=>{window.clearTimeout(timer);unsubscribe();invalidate();};
  },[load,owner,invalidate]);

  async function claim(){
    if(!owner||useSession.getState().userId!==owner||busy)return;
    const run=revision.current;
    const current=()=>run===revision.current&&useSession.getState().userId===owner;
    setBusy(true);setError(null);setNotice(null);
    try{
      const path="/api/rewards/referral",res=await apiFetch(path,{method:"POST",redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({code})});
      const payload=await res.json();
      if(!current())return;
      if(res.status!==201||res.redirected||res.url!==new URL(path,window.location.origin).href||
        res.headers.get("content-type")?.split(";")[0]!=="application/json"||payload.scope!=="self"||payload.ownerId!==owner||
        typeof payload.notice!=="string"||typeof payload.referral?.id!=="string")
        throw new Error("Could not verify the referral receipt. Check before trying again.");
      setNotice(payload.notice);setCode("");setBusy(false);
      await load();
    }catch(e){if(current())setError(e instanceof Error?e.message:"Could not record that code");}
    finally{if(current())setBusy(false);}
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
          Rewards are not running in this pilot yet. No new credit is being earned. Existing recorded balances are retained for review.
        </p>
      ) : null}

      {data.historyReviewRequired ? <p role="status" className="rounded-xl border border-foreground/10 p-4 text-sm text-muted">Reward progress counts only verified paid orders. Some earlier orders need review; existing credit history has not been changed.</p> : null}

      <section className="card-surface space-y-3 p-5">
        <p className="text-sm text-muted">{data.enabled?"Available credit":"Verified credit · programme paused"}</p>
        <p className="text-4xl font-semibold tracking-tight">{rand(data.balance.availableCents)}</p>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
          {data.balance.pendingCents > 0 ? <span>{rand(data.balance.pendingCents)} on hold</span> : null}
          {data.balance.reviewCents>0?<span>{rand(data.balance.reviewCents)} recorded credit under review</span>:null}
          {data.balance.reviewReservedCents>0?<span>{rand(data.balance.reviewReservedCents)} applied credit requires verification</span>:null}
          {data.balance.reservedCents > 0 ? <span>{rand(data.balance.reservedCents)} applied to an order</span> : null}
          <span>Covers up to {data.redeemMaxPercent}% of an order</span>
        </div>
      </section>

      {data.balance.reviewLotCount>0?<p role="status" className="rounded-xl border border-foreground/10 p-4 text-sm text-muted">Credit under review is retained in your history but is not available for checkout.</p>:null}

      {data.balance.lots.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Where it came from</h2>
          <ul className="space-y-2">
            {data.balance.lots.map((lot) => (
              <li key={lot.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm">{lot.reason}</p>
                  <div className="shrink-0 text-right"><p className="font-semibold">{rand(lot.remainingCents)}</p>{lot.reviewReason?<p className="text-xs text-muted">Under review</p>:null}</div>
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

      <section className="card-surface space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">{data.tier.label}</h2>
        </div>
        <p className="text-sm text-muted">
          {data.tier.ordersInWindow} verified paid {data.tier.ordersInWindow === 1 ? "order" : "orders"} in the last{" "}
          {data.tier.windowDays} days.
          {data.tier.nextTier
            ? ` ${data.tier.nextTier.ordersNeeded} more for ${data.tier.nextTier.label}.`
            : " This is the top tier."}
        </p>
        <p className="text-xs text-muted">
          Tiers count how often you order, not how much you spend.
        </p>
      </section>

      {data.missions.length ? (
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
              <p className="mt-2 text-xs text-muted">
                {mission.progress} of {mission.target}
              </p>
            </article>
          ))}
        </section>
      ) : null}

      <section className="card-surface space-y-3 p-5">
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
              className="min-w-0 w-full flex-1 rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 font-mono text-base uppercase outline-none focus:border-primary/40"
            />
            <Button size="sm" className="shrink-0 min-h-11" disabled={busy || code.trim().length < 6} onClick={() => void claim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Use code
            </Button>
          </div>
        </div>

        {notice ? <p className="text-xs text-primary" role="status">{notice}</p> : null}
        {error ? <p className="text-xs text-danger" role="alert">{error}</p> : null}
      </section>

      {data.badges.some((badge) => badge.earned) ? (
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
