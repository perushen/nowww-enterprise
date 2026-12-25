"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { apiFetch,useSession } from "@/lib/store";
import { Button } from "@/components/ui/button";

type Row={bookingId:string;status:string;paymentStatus:string;provider:string;provenance:string;reason:string;chargeCents:number|null;refundProvenance:string;
  ledger:{merchantCents:number;driverCents:number;netCents:number;entryCount:number}|null;requiresReview:boolean};
type Report={scope:"operator";readOnly:true;checkedAt:string;inventory:Row[];pageCounts:Record<string,number>;hasMore:boolean;nextCursor:string|null};
const money=(cents:number|null|undefined)=>typeof cents==="number"?"R "+(cents/100).toFixed(2):"Not verified";
export default function PaymentProvenancePage(){
  const owner=useSession(state=>state.userId);
  return <AccountInventory key={owner} owner={owner}/>;
}
function AccountInventory({owner}:{owner:string}){
  const [report,setReport]=useState<Report|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const generation=useRef(0);
  const invalidate=useCallback(()=>{generation.current++;},[]);
  const load=useCallback(async(after?:string)=>{
    const run=++generation.current;const current=()=>run===generation.current&&useSession.getState().userId===owner;
    setBusy(true);setError("");setReport(null);
    try{
      const path="/api/admin/payment-provenance"+(after?"?after="+encodeURIComponent(after):"");
      const res=await apiFetch(path,{cache:"no-store",redirect:"error"});
      if(!res.ok||res.redirected||res.status!==200||res.url!==new URL(path,window.location.origin).href||res.headers.get("content-type")?.split(";")[0]!=="application/json")throw new Error("Could not verify this page.");
      const value=await res.json() as Report;
      if(value.scope!=="operator"||value.readOnly!==true||!Array.isArray(value.inventory)||value.inventory.length>50||typeof value.hasMore!=="boolean"||
        !value.pageCounts||!Number.isFinite(Date.parse(value.checkedAt))||
        (value.hasMore&&(typeof value.nextCursor!=="string"||!/^[a-zA-Z0-9_-]{1,160}$/.test(value.nextCursor)))||
        value.inventory.some(row=>!row||typeof row.bookingId!=="string"||typeof row.reason!=="string"||typeof row.provenance!=="string"||!["NOT_RECORDED","VERIFIED_FULL_LIVE","SANDBOX_OBSERVATION","REVIEW_REQUIRED"].includes(row.refundProvenance)))throw new Error("Could not verify this page.");
      if(current())setReport(value);
    }catch{if(current())setError("Payment reconciliation unavailable. No financial decision was made.");}
    finally{if(current())setBusy(false);}
  },[owner]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>{window.clearTimeout(timer);invalidate();};},[load,invalidate]);
  return <section aria-labelledby="provenance-heading" className="space-y-5">
    <header><Link href="/admin/payments" className="text-sm underline">Back to payment review</Link><h1 id="provenance-heading" className="text-3xl font-semibold mt-3">Payment provenance</h1><p className="text-muted mt-2">Read-only evidence. An observed ledger allocation is not money cleared for payout. Unverified or conflicting records remain held.</p></header>
    <Button disabled={busy} onClick={()=>void load()}>Refresh first page</Button>
    {busy&&<p role="status">Checking stored payment evidence…</p>}
    {error&&<p role="alert" className="text-warning">{error}</p>}
    {report&&<>
      <p className="text-sm text-muted">Checked {new Date(report.checkedAt).toLocaleString("en-ZA")} · {report.inventory.length} records on this page only.</p>
      <p className="font-medium text-sm">Charge evidence on this page</p>
      <div className="grid gap-2 sm:grid-cols-5">{Object.entries(report.pageCounts).map(([name,count])=><div key={name} className="card-surface p-3"><p className="text-xs text-muted">{name.replaceAll("_"," ")}</p><p className="font-semibold">{count}</p></div>)}</div>
      {!report.inventory.length?<p>No records found on this page.</p>:<div className="grid gap-3">{report.inventory.map(row=><article className="card-surface p-4" key={row.bookingId}>
        <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold break-all">{row.bookingId}</h2><span className={row.requiresReview?"text-warning":"text-muted"}>Charge: {row.provenance.replaceAll("_"," ")}</span></div>
        <p className="text-sm text-muted">{row.provider} · {row.paymentStatus} · {row.reason.replaceAll("_"," ")}</p>
        <p className="text-sm mt-2">Matched charge: {money(row.chargeCents)}</p>
        <p className="text-sm text-muted">Refund evidence: {row.refundProvenance.replaceAll("_"," ")}</p>
        <p className="text-sm text-muted">Observed signed ledger: merchant {money(row.ledger?.merchantCents)} · driver {money(row.ledger?.driverCents)} · net {money(row.ledger?.netCents)}</p>
      </article>)}</div>}
      {report.hasMore&&report.nextCursor&&<Button disabled={busy} onClick={()=>void load(report.nextCursor!)}>Next page</Button>}
    </>}
  </section>;
}
