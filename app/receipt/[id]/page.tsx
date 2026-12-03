"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch, useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";

type Receipt={bookingId:string;service:string;currency:string;status:string;paymentStatus:string;totalCents:number;creditAppliedCents:number;chargedCents:number;transportCents:number;paidAt:string|null;completedAt:string|null;items:Array<{name:string;quantity:number;unitPriceCents:number;lineTotalCents:number}>;refund:{status:string;amountCents:number|null};goodsRefundedCents?:number;goodsRefunds?:Array<{reference:string;item:string;quantity:number;amountCents:number;currency:string;status:string}>;substitutions?:Array<{original:string;replacement:string;variant:string|null;quantity:number}>};

function ReceiptContent({id}:{id:string}){
 const [receipt,setReceipt]=useState<Receipt|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  void(async()=>{
   try{
    const response=await apiFetch(`/api/bookings/${encodeURIComponent(id)}/receipt`,{signal:controller.signal,cache:"no-store"});
    const data=await response.json();if(controller.signal.aborted)return;
    if(!response.ok)throw new Error(data.error||"Receipt unavailable.");
    setReceipt(data.receipt);setError("");
   }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Receipt unavailable. Please retry.");}
   finally{if(!controller.signal.aborted)setLoading(false);}
  })();return()=>controller.abort();
 },[id,attempt]);
 return <AppShell><main id="main-content" className="container-app max-w-2xl py-8"><h1 className="text-3xl mb-5">Your receipt</h1>
 {loading&&<p role="status">Loading your receipt…</p>}
 {error&&<div role="alert"><p>{error}</p><button className="text-link" onClick={()=>{setLoading(true);setAttempt(a=>a+1);}}>Retry</button></div>}
 {receipt&&<section className="card-surface space-y-4 p-5"><p className="text-sm break-all">Request {receipt.bookingId}</p><p>{receipt.service==="RIDE"?"Ride":receipt.service==="DELIVERY"?"Delivery":"Order"} · {receipt.status.toLowerCase().replaceAll("_"," ")}</p>
 <p>Payment: {receipt.paymentStatus.toLowerCase().replaceAll("_"," ")}</p>
 {receipt.items.length>0&&<ul className="space-y-2">{receipt.items.map((item,index)=><li key={index} className="flex justify-between gap-3"><span>{item.quantity} × {item.name}</span><span>{formatZar(item.lineTotalCents/100)}</span></li>)}</ul>}
 <dl className="space-y-2"><div className="flex justify-between"><dt>Transport</dt><dd>{formatZar(receipt.transportCents/100)}</dd></div><div className="flex justify-between"><dt>Total</dt><dd>{formatZar(receipt.totalCents/100)}</dd></div>{receipt.creditAppliedCents>0&&<div className="flex justify-between"><dt>Credit applied</dt><dd>{formatZar(receipt.creditAppliedCents/100)}</dd></div>}<div className="flex justify-between"><dt>Payment amount</dt><dd>{formatZar(receipt.chargedCents/100)} {receipt.currency}</dd></div></dl>
 {receipt.paidAt&&<p className="text-sm text-muted">Payment recorded {new Date(receipt.paidAt).toLocaleString("en-ZA")}</p>}{receipt.completedAt&&<p className="text-sm text-muted">Completed {new Date(receipt.completedAt).toLocaleString("en-ZA")}</p>}
 {!!receipt.substitutions?.length&&<div><h2 className="text-lg">Agreed replacements</h2><ul>{receipt.substitutions.map((item,index)=><li key={index} className="text-sm">{item.quantity} × {item.original} replaced by {item.replacement}{item.variant?` · ${item.variant}`:""}. Original paid line retained above.</li>)}</ul></div>}
 {!!receipt.goodsRefunds?.length&&<div><h2 className="text-lg">Goods adjustments</h2><ul className="space-y-2">{receipt.goodsRefunds.map(item=><li key={item.reference} className="text-sm">{item.quantity} × {item.item}: {formatZar(item.amountCents/100)} · {item.status.toLowerCase().replaceAll("_"," ")}. {item.status==="CONFIRMED"?"Provider-confirmed refund; bank timing varies.":"This is not a confirmed refund."}</li>)}</ul><p className="text-sm">Confirmed goods refunds: {formatZar((receipt.goodsRefundedCents??0)/100)}. Delivery fees remain as agreed.</p></div>}
 {receipt.refund.status!=="NONE"&&<p className="text-sm">Refund: {receipt.refund.status.toLowerCase().replaceAll("_"," ")}. Your bank determines when a confirmed refund appears.</p>}
 <button className="text-link print:hidden" onClick={()=>window.print()}>Print or save receipt</button></section>}
 <div className="flex flex-wrap gap-4 mt-6"><Link className="text-link" href={`/track/${encodeURIComponent(id)}`}>View request</Link><Link className="text-link" href={`/support?bookingId=${encodeURIComponent(id)}&category=PAYMENT_ISSUE`}>Receipt or payment help</Link></div>
 </main></AppShell>;
}
export default function ReceiptPage(){const userId=useSession(s=>s.userId);const params=useParams();const id=String(params.id||"");return <ReceiptContent key={`${id}:${userId}`} id={id}/>;}
