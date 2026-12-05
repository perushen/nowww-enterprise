"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch, reachFetch, useSession } from "@/lib/store";

const endpoint="/api/checkout/cash/workflow";
const labels={prepare:"Accept and prepare",ready:"Mark ready for pickup",accept:"Accept cash-test order",pickup:"Verify store pickup",arrive:"Mark arrived",collect:"Verify PIN and record cash",remit:"Confirm cash return"} as const;
type Action=keyof typeof labels;
type Role="VENDOR"|"DRIVER"|"ADMIN";
type Row={bookingId:string,status:string,merchantStatus:string,paymentStatus:string,amountCents:number,
 custody:"NOT_COLLECTED"|"WITH_GENERAL"|"REMITTED",action:Action|null,pickupPin?:string};

function amountToCents(s:string){
 const m=s.trim().match(/^(\d{1,3})(?:[.,](\d{1,2}))?$/);
 return m?Number(m[1])*100+Number((m[2]??"").padEnd(2,"0")):null;
}
function stateLine(row:Row){
 if(row.custody==="REMITTED")return "Cash reconciled by Ops";
 if(row.custody==="WITH_GENERAL")return "Delivered. Cash held by the General.";
 if(row.status==="ARRIVED")return "At the door · cash still due";
 if(row.status==="IN_PROGRESS")return "In transit · cash still due";
 if(row.status==="ASSIGNED")return "General assigned · cash still due";
 if(row.merchantStatus==="READY")return "Ready for pickup · cash still due";
 if(row.merchantStatus==="PREPARING")return "Preparing · cash still due";
 return "Awaiting merchant · cash still due";
}
const cashFetch = process.env.NEXT_PUBLIC_SUPABASE_URL ? reachFetch : apiFetch;

export function CashRehearsalPanel({role}:{role:Role}){
 const identity=useSession(s=>s.userId);
 const currentRole=useSession(s=>s.role);
 // Deployment flag affects visibility only. API scope is checked separately.
 if ((process.env.NODE_ENV==="production" && process.env.NEXT_PUBLIC_NOWWW_STAGING_CASH!=="true") || !identity || currentRole!==role) return null;
 return <Panel key={identity+":"+role} identity={identity} role={role}/>;
}
function Panel({identity,role}:{identity:string;role:Role}){
 const [rows,setRows]=useState<Row[]|null>(null);
 const [issue,setIssue]=useState("");
 const refresh=useCallback(async (signal?:AbortSignal)=>{
  try{
   const result=await cashFetch(endpoint,{signal,cache:"no-store"});
   if(signal?.aborted)return;
   if([401,403,404].includes(result.status)){setRows(null);return;}
   const data=await result.json();
   if(signal?.aborted)return;
   if(!result.ok||data.testOnly!==true||!Array.isArray(data.orders))throw Error("Cash rehearsal summary unavailable.");
   setRows(data.orders);setIssue("");
  }catch{if(!signal?.aborted)setIssue("Can’t refresh the cash rehearsal. Check the connection.");}
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  const initial=setTimeout(()=>void refresh(controller.signal),0);
  return ()=>{clearTimeout(initial);controller.abort();};
 },[refresh]);
 if(!rows)return null;
 return <section aria-label="Cash delivery rehearsal" className="min-w-0 space-y-3 rounded-2xl border border-border bg-background p-4">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div><p className="text-xs font-bold uppercase tracking-widest text-warning">Rehearsal · no real cash</p><h2 className="text-lg font-semibold">Cash delivery rehearsal</h2></div>
   <Button type="button" size="sm" variant="outline" onClick={()=>void refresh()}>Refresh cash orders</Button>
  </div>
  {issue&&<p role="alert" className="text-sm text-danger">{issue}</p>}
  {rows.length===0?<p className="text-sm text-muted">{role==="ADMIN"?"No completed cash orders to reconcile.":"No cash rehearsal orders waiting here."}</p>:
   <ul className="space-y-2">{rows.map(row=><li key={row.bookingId}><CashCard key={row.action??row.custody} row={row} identity={identity} refresh={refresh}/></li>)}</ul>}
 </section>;
}
function CashCard({row,identity,refresh}:{row:Row;identity:string;refresh:()=>Promise<void>}){
 const [issue,setIssue]=useState("");
 const [busy,setBusy]=useState(false);
 const action=row.action;
 const takesAmount=action==="collect"||action==="remit";
 const takesPin=action==="collect"||action==="pickup";
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!action||busy||useSession.getState().userId!==identity)return;
  setIssue("");
  const form=new FormData(event.currentTarget);
  const entered=amountToCents(String(form.get("amount")??""));
  const pin=String(form.get("pin")??"");
  if(takesAmount&&entered!==row.amountCents){setIssue("Enter the exact cash amount. Nothing has been recorded.");return;}
  if(takesPin&&!/^\d{6}$/.test(pin)){setIssue("Enter the six-digit handover PIN.");return;}
  setBusy(true);
  try{
   const res=await cashFetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({bookingId:row.bookingId,action,...(takesAmount?{amountCents:entered,confirmed:true}:{}),...(takesPin?{pin}:{})})});
   const d=await res.json();
   if(!res.ok||d.testOnly!==true)throw Error(d.error||"Couldn’t record that action.");
   if(useSession.getState().userId===identity)await refresh();
  } catch(e) {setIssue(e instanceof Error?e.message:"Unable to confirm. Refresh before retrying.");}
  finally{setBusy(false);}
 }
 return <article data-order-ref={row.bookingId} className="min-w-0 rounded-xl border border-border p-3">
  <p className="text-sm font-semibold break-words">Order {row.bookingId.slice(0,13)} · R{(row.amountCents/100).toFixed(2)}</p>
  <p className="text-sm text-muted">{stateLine(row)}</p>
  {row.pickupPin&&<p className="text-sm">Store pickup PIN: <strong>{row.pickupPin}</strong></p>}
  {action&&<form noValidate onSubmit={submit} className="mt-3 space-y-3">
   {takesPin&&<label className="block text-sm">Handover PIN<input className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" inputMode="numeric" type="password" maxLength={6} autoComplete="off" required name="pin"/></label>}
   {takesAmount&&<label className="block text-sm">Cash counted (R)<input className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" inputMode="decimal" type="text" autoComplete="off" required name="amount"/></label>}
   <Button className="min-h-11" type="submit" disabled={busy}>{busy?"Recording…":labels[action]}</Button>
  </form>}
  {issue&&<p role="alert" className="mt-2 text-sm text-danger">{issue}</p>}
 </article>;
}
