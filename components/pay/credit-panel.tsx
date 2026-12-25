"use client";

import { apiFetch,useSession } from "@/lib/store";
import { useCallback, useEffect,useRef, useState } from "react";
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
  availableCents:number;reviewCents:number;reservationReviewRequired:boolean;canRemove:boolean;
  maxApplicableCents: number;
  maxRedeemPercent: number;
  canApply: boolean;
};

const rand = (cents: number) => `R${(cents / 100).toFixed(2)}`;

export function CreditPanel({bookingId,onChange}:{bookingId:string;onChange?:()=>void}){
 const owner=useSession(state=>state.userId);
 return <AccountCreditPanel key={owner+":"+bookingId} owner={owner} bookingId={bookingId} onChange={onChange}/>;
}
function AccountCreditPanel({ bookingId,onChange,owner }:{bookingId:string;onChange?:()=>void;owner:string}){
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revision=useRef(0);
  const invalidate=useCallback(()=>{revision.current++;},[]);
  const load=useCallback(async()=>{
    const run=++revision.current;const current=()=>run===revision.current&&useSession.getState().userId===owner;
    setSnapshot(null);
    if(!owner)return;
    try{
      const path=`/api/rewards/redeem?bookingId=${encodeURIComponent(bookingId)}`;
      const res=await apiFetch(path,{cache:"no-store",redirect:"error"});
      if(!current()||res.status!==200||res.redirected||res.url!==new URL(path,window.location.origin).href||
        res.headers.get("content-type")?.split(";")[0]!=="application/json")return;
      const data=await res.json();
      if(!current()||data.scope!=="self"||data.ownerId!==owner||data.bookingId!==bookingId||
        typeof data.reservationReviewRequired!=="boolean"||typeof data.canRemove!=="boolean"||
        ![data.reviewCents,data.availableCents,data.totalCents,data.amountDueCents,data.creditAppliedCents,data.maxApplicableCents].every(n=>Number.isSafeInteger(n)&&n>=0)||
        data.totalCents!==data.amountDueCents+data.creditAppliedCents)return;
      setSnapshot(data as Snapshot);
    }catch{/* An unavailable credit panel cannot authorize a discount. */}
  },[bookingId,owner]);
  useEffect(()=>{
    const timer=window.setTimeout(()=>void load(),0);
    const stop=useSession.subscribe((state,previous)=>{
      if(state.userId!==previous.userId){invalidate();setSnapshot(null);setBusy(false);setError(null);if(state.userId===owner)void load();}
    });
    return()=>{window.clearTimeout(timer);stop();invalidate();};
  },[load,owner,invalidate]);
  async function change(method:"POST"|"DELETE",creditCents?:number){
    if(busy||!owner||useSession.getState().userId!==owner)return;
    const run=revision.current;const current=()=>run===revision.current&&useSession.getState().userId===owner;
    setBusy(true);setError(null);
    const path=method==="POST"?"/api/rewards/redeem":`/api/rewards/redeem?bookingId=${encodeURIComponent(bookingId)}`;
    try{
      const response=await apiFetch(path,{method,redirect:"error",...(method==="POST"?{headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId,creditCents})}:{})});
      const data=await response.json();if(!current())return;
      if(response.status!==200||response.redirected||response.url!==new URL(path,window.location.origin).href||
        response.headers.get("content-type")?.split(";")[0]!=="application/json"||data.scope!=="self"||
        data.ownerId!==owner||data.bookingId!==bookingId||!Number.isSafeInteger(data.creditAppliedCents)||data.creditAppliedCents<0||
        !Number.isSafeInteger(data.amountDueCents)||data.amountDueCents<0||
        (method==="DELETE"?data.creditAppliedCents!==0:data.creditAppliedCents<=0||data.creditAppliedCents>Number(creditCents)))
        throw new Error("Could not verify the credit change. Check your order before trying again.");
      setBusy(false);await load();if(useSession.getState().userId===owner)onChange?.();
    }catch(e){if(current()){setSnapshot(null);setError(e instanceof Error?e.message:"Could not verify the credit change.");}}
    finally{if(current())setBusy(false);}
  }
  // Nothing to say: no rewards, no credit, or an order credit cannot be used on.
  if(!snapshot&&error)return <p role="alert" className="text-sm text-danger">{error}</p>;
  if(!snapshot||(!snapshot.enabled&&!snapshot.creditAppliedCents&&!snapshot.reviewCents))return null;
  if (!snapshot.creditAppliedCents && !snapshot.canApply&&!snapshot.reviewCents) return null;

  return (
    <div className="rounded-2xl border border-primary/25 bg-primary/[0.05] p-4">
      <div className="flex items-center gap-2">
        <Wallet className="h-4 w-4 text-primary" aria-hidden="true" />
        <p className="font-semibold">Reward credit</p>
      </div>

      {snapshot.reviewCents>0?<p className="mt-2 text-sm text-muted">Recorded reward credit of {rand(snapshot.reviewCents)} is under review and cannot be used.</p>:null}
      {snapshot.reservationReviewRequired?<p role="alert" className="mt-2 text-sm text-danger">Applied credit requires verification before paying.</p>:null}
      {snapshot.creditAppliedCents > 0 ? (
        <>
          <p className="mt-2 text-sm">
            {rand(snapshot.creditAppliedCents)} of credit is covering part of this order.
          </p>
          <p className="mt-1 text-sm text-muted">
            {rand(snapshot.totalCents)} order · {rand(snapshot.amountDueCents)} to pay
          </p>
          <Button variant="ghost" size="sm" className="mt-2" disabled={busy||!snapshot.canRemove} onClick={() => void change("DELETE")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Use card for the whole order instead
          </Button>
        </>
      ) : snapshot.canApply? (
        <>
          <p className="mt-2 text-sm">
            You have {rand(snapshot.availableCents)}. Up to {rand(snapshot.maxApplicableCents)} can go towards this
            order.
          </p>
          <p className="mt-1 text-xs text-muted">
            Credit can cover up to {snapshot.maxRedeemPercent}% of an order; the rest is paid normally.
          </p>
          <Button size="sm" className="mt-2" disabled={busy||!snapshot.canApply} onClick={() => void change("POST",snapshot.maxApplicableCents)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Use {rand(snapshot.maxApplicableCents)} credit
          </Button>
        </>
      ):null}

      {error ? <p className="mt-2 text-xs text-danger" role="alert">{error}</p> : null}
    </div>
  );
}
