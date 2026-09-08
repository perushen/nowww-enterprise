"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Check, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { CartSummary } from "@/components/marketplace/catalogue";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
function ReviewRequest() {
  const search = useSearchParams();
  const cart = useSession(s => s.cart);
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState(search.get("prompt") || "");
  const [saved, setSaved] = useState(false);
  useEffect(() => { queueMicrotask(() => { try { const draft = JSON.parse(sessionStorage.getItem("nowww-request-draft") || "null"); if (draft) { setAddress(draft.address || ""); if (!search.get("prompt")) setNotes(draft.notes || ""); setSaved(true); } } catch { /* A fresh draft remains usable. */ } }); }, [search]);
  const type = (search.get("type") || "GROCERY").toUpperCase();
  const subtotal = cart.reduce((s,p) => s + p.price * p.qty, 0);
  return <main id="main-content" className="container-app pb-12"><div className="page-intro"><Link className="text-link" href="/feed"><ArrowLeft size={15} /> Back to exploring</Link><h1>A moment to make it yours.</h1><p>Review your items and delivery details before anything is placed.</p><div className="review-steps"><span>01 Choose</span><strong>02 Review</strong><span>03 Approve</span><span>04 Track</span></div></div><div className="review-layout"><div className="space-y-6"><section className="card-surface p-6"><h2 className="text-xl mb-5">Delivery details</h2><label className="block text-sm mb-4">Delivery address<input className="input-field mt-2" value={address} onChange={e=>{setAddress(e.target.value);setSaved(false);}} autoComplete="street-address" placeholder="Enter your address" /></label><label className="block text-sm">Anything else to know?<textarea className="input-field mt-2" value={notes} onChange={e=>{setNotes(e.target.value);setSaved(false);}} rows={3} placeholder="Delivery instructions or preferences" /></label><button className="action-secondary mt-4" onClick={()=>{try{sessionStorage.setItem("nowww-request-draft",JSON.stringify({address,notes}));setSaved(true);}catch{setSaved(false);}}}>{saved ? <><Check size={16}/> Details saved for this session</> : "Save details"}</button><p className="text-xs text-muted mt-3" role="status">{saved ? "Your details have been saved on this device. No order has been placed." : "Saving details does not place an order."}</p></section><section className="card-surface p-6"><h2 className="text-xl mb-5">Price review</h2><dl className="text-sm space-y-4"><div className="flex justify-between"><dt>Listed item subtotal</dt><dd>{cart.length ? formatZar(subtotal) : "No items selected"}</dd></div><div className="flex justify-between"><dt>Delivery and service fees</dt><dd className="text-muted">Not yet quoted</dd></div><div className="flex justify-between border-t border-border pt-4"><dt>Final total</dt><dd>Awaiting confirmation</dd></div></dl><div className="status-note mt-6"><ShieldCheck size={20}/><span>Final pricing and fulfilment are not available for this request yet. Approval and payment will become available after those details are confirmed.</span></div><button className="action-primary w-full mt-4" disabled>Awaiting a confirmed quote</button><p className="text-xs text-muted mt-3">No charge or booking has been made.</p></section><div className="flex flex-wrap gap-6"><Link href="/agent" className="text-link">Refine this with Noah <ArrowUpRight size={15}/></Link>{type === "RIDE" && <Link href="/ride" className="text-link">Get a route estimate <ArrowUpRight size={15}/></Link>}</div></div><CartSummary reviewLink={false} /></div></main>;
}
export default function OrderPage(){return <AppShell><Suspense fallback={<p className="container-app py-12">Loading your review…</p>}><ReviewRequest/></Suspense></AppShell>;}
