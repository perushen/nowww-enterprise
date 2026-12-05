"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { AddressSearch } from "@/components/map/address-search";
import { LiveMap } from "@/components/map/live-map";
import { RideOptions } from "@/components/ride/ride-options";
import { getRideProduct } from "@/lib/ride/products";
import { FareBreakdown } from "@/components/ride/fare-breakdown";
import { apiFetch, useSession } from "@/lib/store";
import type { FareOption, Place, TransportQuote } from "@/lib/transport";
import { formatZar } from "@/lib/utils";
import { GENERAL_MEANS } from "@/lib/terms";
function TransportRequestForm({service}:{service:"RIDE"|"DELIVERY"}){
 const search=useSearchParams();
 const userId=useSession(s=>s.userId);
 const promptPickup=search.get("pickup")?.slice(0,300)||"",promptDestination=search.get("destination")?.slice(0,300)||"";
 const [pickup,setPickup]=useState(""),[destination,setDestination]=useState("");
 const [from,setFrom]=useState<Place|null>(null),[to,setTo]=useState<Place|null>(null);
 const [product,setProduct]=useState("go"),[review,setReview]=useState<{quote:TransportQuote;token:string}|null>(null);
 /**
  * What each tier costs on the route that was measured.
  *
  * Kept when the tier changes and dropped when an address does, because these
  * belong to the route rather than to the choice: switching tier must not blank
  * five prices that are still correct, and changing an address must not leave
  * prices on screen for a journey nobody asked about.
  */
 const [options,setOptions]=useState<FareOption[]|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[login,setLogin]=useState(false),[approved,setApproved]=useState(false),[bookingId,setBookingId]=useState("");
 const [confirming,setConfirming]=useState(false);
 const [unconfirmed,setUnconfirmed]=useState(false);
 const outcomeRef=useRef<"idle"|"sending"|"unknown"|"saved">("idle");
 const locked=service==="RIDE"&&Boolean(confirming||unconfirmed||bookingId);
 const quoteRequest=useRef<AbortController|null>(null),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;quoteRequest.current?.abort();};},[]);
 /**
  * Whether the pickup field may fill itself in from the device.
  *
  * False until the restore below has run, because it runs in a timeout and
  * locating takes a few hundred milliseconds: deciding this at mount would let
  * the device address land on top of a route the person had saved. Set once,
  * and only when nothing else has claimed the pickup.
  */
 const [autoPickup,setAutoPickup]=useState(false);
 function reset(){if(service==="RIDE"&&outcomeRef.current!=="idle")return;if(quoteRequest.current){quoteRequest.current.abort();quoteRequest.current=null;setBusy(false);}setReview(null);setApproved(false);setBookingId("");setError("");setLogin(false);}
 /** A different route means every price on screen is for the wrong journey. */
 function resetRoute(){reset();setOptions(null);}
 useEffect(()=>{const timer=setTimeout(()=>{
  // Returns true when something other than the device has supplied the pickup,
  // in which case the field must be left exactly as it was found.
  const restore=()=>{
   if(promptPickup||promptDestination){setPickup(promptPickup);setDestination(promptDestination);setFrom(null);setTo(null);setReview(null);setApproved(false);setBookingId("");return Boolean(promptPickup);}
   const retryKey=service==="RIDE"&&userId?`nowww-new-fare-${userId}`:null;
   const retried=retryKey?sessionStorage.getItem(retryKey):null;
   if(retried&&retryKey)sessionStorage.removeItem(retryKey);
   const raw=retried||sessionStorage.getItem("nowww-route-"+service);if(!raw)return false;
   const draft=JSON.parse(raw);if(Date.now()-draft.savedAt>3600000)return false;
   if(!draft.from||!draft.to)return false;
   setFrom(draft.from);setTo(draft.to);setPickup(draft.from.address);setDestination(draft.to.address);
   if(["go","comfort","xl","black","moto"].includes(draft.product))setProduct(draft.product);
   return true;
  };
  let claimed=true;
  try{claimed=restore();}catch{claimed=false;/* Optional draft recovery */}
  setAutoPickup(!claimed);
 },0);return()=>clearTimeout(timer);},[service,promptPickup,promptDestination,userId]);
 function saveRoute(){try{sessionStorage.setItem("nowww-route-"+service,JSON.stringify({from,to,product,savedAt:Date.now()}));}catch{/* Optional draft recovery */}}
 async function request(path:string,body:object,signal?:AbortSignal){
  saveRoute();
  const res=await apiFetch(path,{method:"POST",body:JSON.stringify(body),signal});const data=await res.json();
  if(!active.current||signal?.aborted)throw new DOMException("Request superseded","AbortError");
  if(!res.ok){if(res.status===401)setLogin(true);throw Object.assign(new Error(data.error||"Please try again."), {status:res.status});}return data;
 }
 async function quote(){if(!from||!to||busy||(service==="RIDE"&&outcomeRef.current!=="idle"))return;const controller=new AbortController();quoteRequest.current=controller;setBusy(true);setError("");setLogin(false);if(service==="RIDE"){setReview(null);setApproved(false);}try{
  const data=await request("/api/transport/quote",{service,productId:product,pickup:from,dropoff:to},controller.signal);
  if(controller.signal.aborted||quoteRequest.current!==controller)return;
  setReview({quote:data.quote,token:data.token});
  // Payment retry belongs to the quote that created its request. A refreshed
  // fare needs a new request before checkout can charge that reviewed fare.
  setBookingId("");
  setOptions(Array.isArray(data.options)?data.options:null);
  setApproved(false);
 }catch(e){if(!controller.signal.aborted&&active.current)setError(e instanceof Error?e.message:"Quote unavailable");}finally{if(quoteRequest.current===controller){quoteRequest.current=null;if(active.current)setBusy(false);}}}
 async function confirm(){
  if(!review||(!approved&&!unconfirmed&&!bookingId)||busy||outcomeRef.current==="sending")return;
  const previous=outcomeRef.current;
  outcomeRef.current="sending";
  setBusy(true);setConfirming(true);setError("");
  let savedId=bookingId;
  try{
   const result=bookingId?{bookingId,paymentStatus:"UNPAID"}:await request("/api/transport/confirm",{token:review.token,confirmed:true});
   if(typeof result.bookingId!=="string"||!result.bookingId)throw new Error("Missing booking reference.");
   savedId=result.bookingId;setBookingId(savedId);setUnconfirmed(false);outcomeRef.current="saved";
   if(result.paymentStatus==="PAID"||previous==="unknown"){window.location.assign("/track/"+savedId);return;}
   const payment=await request("/api/checkout",{bookingId:savedId,provider:"auto"});
   const url=safeCheckoutUrl(payment.url,payment.provider);
   window.location.assign(url);
  }catch(e){
   if(!active.current)return;
   const status=e && typeof e==="object" && "status" in e ? e.status : undefined;
   if(service==="RIDE"&&!savedId&&(previous==="unknown"||status===undefined||status===429||typeof status==="number"&&status>=500)){
    outcomeRef.current="unknown";setUnconfirmed(true);
    setError("We couldn’t confirm whether your request was saved. Retry this same request or open Orders before starting another ride.");
   }else{
    outcomeRef.current=savedId?"saved":"idle";
    setError(e instanceof Error?e.message:"Request failed");
   }
  }finally{if(active.current){setBusy(false);setConfirming(false);}}
 }
 const prices=options?.length?Object.fromEntries(options.map(o=>[o.productId,o.totalCents])):null;
 /**
  * The tier a signed, payable quote exists for. Only ever the tier that quote
  * was actually issued against, so the confirmed fare cannot be attributed to a
  * card it was not issued for.
  */
 const quotedId=review?review.quote.productId:null;
 const selectedName=getRideProduct(product)?.name??"this ride";
 const needsFare=service==="RIDE"&&Boolean(prices)&&quotedId!==product;
 const cta=busy?"Working…":review&&quotedId===product&&!review.quote.availableDrivers?"Check availability again":needsFare?"Get fare for "+selectedName:quotedId===product?"Refresh fare":"Get route & fare";
 return <AppShell><main id="main-content" className="container-app pb-24">
  <div className="page-intro">
   <span className="eyebrow">{service==="RIDE"?"YOUR NEXT JOURNEY":"FROM HERE TO THERE"}</span>
   <h1>{service==="RIDE"?"Where to next?":"Send a parcel."}</h1>
   <p>Choose your route. Review the fare. Follow your General — {GENERAL_MEANS} — from pickup to arrival.</p>
  </div>
  <div className="ride-layout">
   <section className="surface-panel p-6 sm:p-8"><div className="space-y-5">
    {(promptPickup||promptDestination)&&<p role="status" className="text-sm text-primary">Your ride request is started. Select the matching address below and confirm your pickup to get a fare.</p>}

    {/* The two ends of one journey, joined, rather than two unrelated fields. */}
    <fieldset disabled={confirming||locked}>
     <legend className="sr-only">Your route</legend>
     <div className="route-rail">
     <span className="route-rail-track" aria-hidden><i className="route-dot-from"/><i className="route-line"/><i className="route-dot-to"/></span>
     <div className="route-rail-fields">
      <AddressSearch autoLocate={autoPickup} searchOnLoad={!!promptPickup} label="Pickup" value={pickup} onChange={v=>{if(confirming||(service==="RIDE"&&outcomeRef.current!=="idle"))return;setPickup(v);setFrom(null);resetRoute();}} onSelect={p=>{if(confirming||(service==="RIDE"&&outcomeRef.current!=="idle"))return;setFrom(p);resetRoute();}} placeholder="Choose a pickup address"/>
      <AddressSearch allowCurrentLocation={false} searchOnLoad={!!promptDestination} label="Destination" value={destination} onChange={v=>{if(confirming||(service==="RIDE"&&outcomeRef.current!=="idle"))return;setDestination(v);setTo(null);resetRoute();}} onSelect={p=>{if(confirming||(service==="RIDE"&&outcomeRef.current!=="idle"))return;setTo(p);resetRoute();}} placeholder="Choose a destination"/>
     </div>
     </div>
    </fieldset>

    {service==="RIDE"&&<div className="space-y-2">
     <p className="text-sm text-muted">Ride option</p>
     <RideOptions selected={product} onSelect={id=>{if(service==="RIDE"&&outcomeRef.current!=="idle")return;setProduct(id);reset();}} prices={prices} quotedId={quotedId} disabled={busy||locked}/>
    </div>}
    {service==="DELIVERY"&&<p className="text-sm text-muted">For ordinary parcels only. The sender provides a pickup code; the recipient provides a delivery code. Arrange for both to be available.</p>}

    <button className="action-primary w-full" disabled={!from||!to||busy||locked} onClick={()=>void quote()}>{cta}</button>
    {needsFare&&<p className="text-xs text-muted">Every fare above is priced off your measured route. {selectedName} needs a confirmed fare of its own before you can request it.</p>}

    {review&&quotedId===product&&<div className="noah-review">
     <h2 className="text-xl">{review.quote.testMode?"Test fare":"Confirmed fare"} {formatZar(review.quote.totalCents/100)}</h2>
     <p>{review.quote.route.distanceKm.toFixed(1)} km · Road travel estimate {Math.ceil(review.quote.route.durationMin)} min</p>
     {review.quote.fare&&<FareBreakdown fare={review.quote.fare} distanceKm={review.quote.route.distanceKm}/>}
     {review.quote.availableDrivers>0
       ? <p>{review.quote.availableDrivers} nearby General{review.quote.availableDrivers===1?" was":"s were"} eligible when we checked. A General isn’t assigned until they accept.</p>
       : <p role="status" className="text-sm">No eligible General was found when we checked. No request was placed. You can check again without changing your route.</p>}
     <p className="text-sm">Quote valid for 10 minutes. {review.quote.testMode?"Test payment mode; no real payment will be collected.":""}</p>
     {review.quote.availableDrivers>0&&<><label className="noah-confirm"><input type="checkbox" disabled={busy||locked} checked={approved} onChange={e=>setApproved(e.target.checked)}/>I approve this route and fare and want to request {service==="RIDE"?"a ride":"parcel delivery"}.</label>
     <button className="action-primary w-full" disabled={(!approved&&!unconfirmed&&!bookingId)||busy||!review.quote.availableDrivers} onClick={()=>void confirm()}>{busy?"Checking request…":unconfirmed?"Retry this same request":bookingId?"Retry payment":"Confirm & continue to payment"}</button></>}
    </div>}

    {error&&<p role="alert" className="text-danger text-sm">{error}</p>}
    {login&&<Link onClick={saveRoute} className="text-link" href={`/auth/sign-in?next=${service==="RIDE"?"/ride":"/delivery"}`}>Sign in to continue</Link>}
    {unconfirmed&&<Link className="text-link" href="/orders">Check Orders</Link>}
    {bookingId&&<Link className="text-link" href={`/track/${bookingId}`}>View your request and payment status</Link>}
   </div></section>
   <aside>
    <LiveMap pickup={from||undefined} dropoff={to||undefined} routeCoords={review?.quote.route.geometry.coordinates} height={460}/>
    <p className="text-sm text-muted mt-4">Track actual driver location and order status after assignment. GPS updates require the General’s device to stay connected.</p>
   </aside>
  </div>
 </main></AppShell>;
}


export function TransportRequest({service}:{service:"RIDE"|"DELIVERY"}){const userId=useSession(s=>s.userId);return <Suspense fallback={<p className="p-8">Preparing your route…</p>}><TransportRequestForm key={`${service}:${userId}`} service={service}/></Suspense>;}
