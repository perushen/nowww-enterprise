"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/store";
type Issue="FAILED_COLLECTION"|"RECIPIENT_UNAVAILABLE"|"RETURN_REQUESTED";
type Pending={issue:Issue;reason:string;clientIssueId:string};

export function ParcelIssuePanel({bookingId,status,pickupVerified,otpVerified}:{bookingId:string;status:string;pickupVerified:boolean;otpVerified:boolean}){
 const [reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[pending,setPending]=useState<Pending|null>(null);
 const active=useRef(true);useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const issues:Issue[]=status==="ASSIGNED"&&!pickupVerified?["FAILED_COLLECTION"]:["IN_PROGRESS","ARRIVED"].includes(status)&&pickupVerified&&!otpVerified?[...(status==="ARRIVED"?["RECIPIENT_UNAVAILABLE" as const]:[]),"RETURN_REQUESTED"]:[];
 async function report(issue:Issue){
  if(busy)return;
  const payload=pending||{issue,reason:reason.trim(),clientIssueId:crypto.randomUUID()};
  if(payload.reason.length<10){setError("Explain what happened in at least 10 characters.");return;}
  setPending(payload);setBusy(true);setError("");
  try{const response=await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/parcel-issue`,{method:"POST",body:JSON.stringify(payload)});const data=await response.json();if(!active.current)return;if(!response.ok)throw new Error(data.error||"The report could not be saved.");setNotice(`Case ${data.case.reference}: ${data.notice}`);setPending(null);setReason("");}
  catch(e){if(active.current)setError(e instanceof Error?e.message:"The report could not connect. Retry the same report.");}
  finally{if(active.current)setBusy(false);}
 }
 if(!issues.length)return null;
 const label=(issue:Issue)=>issue==="FAILED_COLLECTION"?"Report failed collection":issue==="RECIPIENT_UNAVAILABLE"?"Report recipient unavailable":"Request return assistance";
 return <section className="card-surface space-y-3 p-5"><h2 className="text-xl">Parcel assistance</h2><p className="text-sm text-muted">These reports ask an operator to help. Your parcel is not marked delivered or returned by reporting a problem.</p>{notice&&<p role="status" className="text-sm">{notice}</p>}<label className="block text-sm">What happened?<textarea className="input-field mt-2" minLength={10} maxLength={2000} value={reason} disabled={busy||Boolean(pending)} onChange={e=>setReason(e.target.value)}/></label>{pending?<button className="action-primary" disabled={busy} onClick={()=>void report(pending.issue)}>{busy?"Sending…":"Retry the same report"}</button>:<div className="flex flex-wrap gap-2">{issues.map(issue=><button key={issue} className="action-secondary" disabled={busy} onClick={()=>void report(issue)}>{label(issue)}</button>)}</div>}{error&&<p role="alert" className="text-sm text-danger">{error}</p>}<Link className="text-link text-sm" href={`/support?bookingId=${encodeURIComponent(bookingId)}&category=DELIVERY_ISSUE`}>View support cases</Link></section>;
}
