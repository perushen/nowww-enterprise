"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {Button} from "@/components/ui/button";
import {apiFetch,useSession} from "@/lib/store";
type Row={lotId:string;kind:string;recordedCents:number;availableCents:number;reviewCents:number;reservedCents:number;reviewReservedCents:number;
 reviewReason:"SOURCE_REVIEW"|"LEDGER_REVIEW"|"REFUND_REVIEW"|null;expiresAt:string|null};
type Report={ownerId:string;checkedAt:string;inventory:Row[];lateRefunds:{referralId:string;clawedBackCents:number;shortfallCents:number;checkedAt:string}[]};
const money=(cents:number)=>"R "+(cents/100).toFixed(2);
const labels={SOURCE_REVIEW:"Award source requires review",LEDGER_REVIEW:"Ledger movements require review",REFUND_REVIEW:"Refund evidence requires review"};
export default function RewardCreditReviewPage(){
 const owner=useSession(state=>state.userId);
 if(!owner)return <p role="status" className="text-sm text-muted">Sign in as an operator to review credit.</p>;
 return <AccountReview key={owner} owner={owner}/>;
}
function AccountReview({owner}:{owner:string}){
 const [account,setAccount]=useState(""),[report,setReport]=useState<Report|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const revision=useRef(0);
 useEffect(()=>{
   const stop=useSession.subscribe((state,previous)=>{if(state.userId!==previous.userId){revision.current++;setReport(null);setAccount("");setBusy(false);setError("");}});
   return()=>{stop();};
 },[]);
 async function lookup(){
   const expected=account.trim(),run=++revision.current;
   const current=()=>run===revision.current&&useSession.getState().userId===owner;
   setReport(null);setError("");setBusy(true);
   try{
     if(!/^[a-zA-Z0-9_-]{1,160}$/.test(expected))throw new Error("Enter an exact account ID.");
     const path="/api/admin/reward-credit-review?ownerId="+encodeURIComponent(expected);
     const res=await apiFetch(path,{cache:"no-store",redirect:"error"});
     if(res.status!==200||res.redirected||res.url!==new URL(path,window.location.origin).href||
        res.headers.get("content-type")?.split(";")[0]!=="application/json")throw new Error("Credit inventory unavailable. No financial decision was made.");
     const data=await res.json();
     if(data.scope!=="operator"||data.readOnly!==true||data.ownerId!==expected||!Number.isFinite(Date.parse(data.checkedAt))||
       !Array.isArray(data.inventory)||data.inventory.length>500||!Array.isArray(data.lateRefunds)||data.lateRefunds.length>100||data.lateRefunds.some((r:Report["lateRefunds"][number])=>!r||typeof r.referralId!=="string"||![r.clawedBackCents,r.shortfallCents].every(n=>Number.isSafeInteger(n)&&n>=0))||data.inventory.some((row:Row)=>!row||typeof row.lotId!=="string"||
       typeof row.kind!=="string"||![row.recordedCents,row.availableCents,row.reviewCents,row.reservedCents,row.reviewReservedCents].every(n=>Number.isSafeInteger(n)&&n>=0)||
       row.availableCents+row.reviewCents!==row.recordedCents||row.reviewReservedCents>row.reservedCents))throw new Error("Could not verify this inventory.");
     if(current())setReport(data);
   }catch(e){if(current())setError(e instanceof Error?e.message:"Credit inventory unavailable.");}
   finally{if(current())setBusy(false);}
 }
 return <section className="space-y-5">
  <header><Link href="/admin/rewards" className="text-sm underline">Back to rewards</Link><h1 className="mt-3 text-3xl font-semibold">Credit review</h1>
   <p className="mt-2 text-sm text-muted">Read-only recorded reward lots. Credit on hold is not cleared to spend, refunded, waived or written off by this screen.</p></header>
  <form className="card-surface space-y-3 p-4" onSubmit={e=>{e.preventDefault();void lookup();}}>
   <label htmlFor="reward-account" className="block text-sm">Customer account ID</label>
   <input id="reward-account" className="w-full min-w-0 rounded-xl border border-foreground/20 bg-background p-3 text-base" value={account}
    onChange={e=>{revision.current++;setAccount(e.target.value);setReport(null);setError("");setBusy(false);}} autoComplete="off"/>
   <Button type="submit" disabled={busy||!account.trim()}>{busy?"Checking…":"Review credit"}</Button>
  </form>
  {error?<p role="alert" className="text-sm text-danger">{error}</p>:null}
  {report?<div className="space-y-3"><p className="text-sm text-muted">Checked {new Date(report.checkedAt).toLocaleString("en-ZA")} · {report.inventory.length} unexpired posted lots.</p>
   {report.inventory.length===0?<p>No current posted lots found. Historical and expired balances are not included.</p>:report.inventory.map(row=><article className="card-surface space-y-2 p-4" key={row.lotId}>
    <h2 className="font-semibold break-all">{row.lotId}</h2><p className="text-sm text-muted">{row.kind.replaceAll("_"," ")} · {row.reviewReason?labels[row.reviewReason]??"Evidence requires review":"Verified source"}</p>
    <p>Available: {money(row.availableCents)} · Under review: {money(row.reviewCents)}</p>
    <p className="text-xs text-muted">Reserved {money(row.reservedCents)} · Reserved under review {money(row.reviewReservedCents)}</p>
   </article>)}
   {report.lateRefunds.length>0?<section className="space-y-2"><h2 className="font-semibold">Late referral refund audit</h2><p className="text-sm text-muted">Referral-wide recorded adjustment and shortfall; no debt was created.</p>{report.lateRefunds.map(r=><article key={r.referralId} className="card-surface p-4"><p className="break-all text-sm">{r.referralId}</p><p>Clawed back {money(r.clawedBackCents)} · Shortfall {money(r.shortfallCents)}</p></article>)}</section>:null}
  </div>:null}
 </section>;
}
