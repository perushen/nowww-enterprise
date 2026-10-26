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
import { clearTransportRecovery, readTransportRecovery, saveTransportRecovery, transportRecoveryKey } from "@/lib/ride/confirmation-recovery";
import { GENERAL_MEANS } from "@/lib/terms";
import { emptyParcelDraft, ParcelFields, type ParcelDraft } from "@/components/ride/parcel-fields";
import type { ParcelPolicy } from "@/lib/parcel";
class TransportRequestError extends Error { constructor(message:string,readonly status:number,readonly code?:string){super(message);} }
function TransportRequestForm({service}:{service:"RIDE"|"DELIVERY"}){
 const userId=useSession(s=>s.userId);
 const draftKey="nowww-route-"+service+":"+(userId||"anonymous");
 const search=useSearchParams();
 const promptPickup=search.get("pickup")?.slice(0,300)||"",promptDestination=search.get("destination")?.slice(0,300)||"";
 const [pickup,setPickup]=useState(""),[destination,setDestination]=useState("");
 const [from,setFrom]=useState<Place|null>(null),[to,setTo]=useState<Place|null>(null);
 const [pickupInstructions,setPickupInstructions]=useState(""),[dropoffInstructions,setDropoffInstructions]=useState("");
 const [parcelDraft,setParcelDraft]=useState<ParcelDraft>(emptyParcelDraft),[parcelPolicy,setParcelPolicy]=useState<ParcelPolicy|null>(null);
 const [now,setNow]=useState(()=>Date.now());
 const [pinTarget,setPinTarget]=useState<"pickup"|"destination"|null>(null);
 const [pinNotice,setPinNotice]=useState("");
 const [routeDetailsOpen,setRouteDetailsOpen]=useState(false);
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
 const [recoveryReady,setRecoveryReady]=useState(false),[recoveryId,setRecoveryId]=useState<string|null>(null),[uncertain,setUncertain]=useState(false);
 const [reviewNotice,setReviewNotice]=useState("");
 const confirmBusy=useRef(false);
 const ownerCurrent=()=>active.current&&useSession.getState().userId===userId;
 const quoteRequest=useRef<AbortController|null>(null),active=useRef(true);
 useEffect(()=>{
  const restore=()=>{try{const id=userId?readTransportRecovery(localStorage,userId):null;setRecoveryId(id);setUncertain(Boolean(id));setRecoveryReady(true);if(id){setReview(null);setApproved(false);}}catch{setRecoveryReady(false);setUncertain(true);setError("Request recovery storage is unavailable. Check Orders before starting another trip.");}};
  const initial=setTimeout(restore,0);
  const changed=(event:StorageEvent)=>{if(userId&&event.key===transportRecoveryKey(userId))restore();};
  window.addEventListener("storage",changed);
  return()=>{clearTimeout(initial);window.removeEventListener("storage",changed);};
 },[userId]);
 useEffect(()=>{if(!review)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[review]);
 useEffect(()=>{active.current=true;return()=>{active.current=false;quoteRequest.current?.abort();};},[]);
 useEffect(()=>{if(service!=="DELIVERY")return;const controller=new AbortController();void(async()=>{try{const response=await apiFetch("/api/parcel/policy",{signal:controller.signal,cache:"no-store"});const data=await response.json();if(!controller.signal.aborted&&response.ok)setParcelPolicy(data);}catch{/* Disabled until an authoritative policy can be read. */}})();return()=>controller.abort();},[service]);
 /**
  * Whether the pickup field may fill itself in from the device.
  *
  * False until the restore below has run, because it runs in a timeout and
  * locating takes a few hundred milliseconds: deciding this at mount would let
  * the device address land on top of a route the person had saved. Set once,
  * and only when nothing else has claimed the pickup.
  */
 const [autoPickup,setAutoPickup]=useState(false);
 function reset(){if(quoteRequest.current){quoteRequest.current.abort();quoteRequest.current=null;setBusy(false);}setReview(null);setApproved(false);setBookingId("");setError("");setLogin(false);}
 /** A different route means every price on screen is for the wrong journey. */
 function resetRoute(){reset();setOptions(null);}
 useEffect(()=>{const timer=setTimeout(()=>{
  // Returns true when something other than the device has supplied the pickup,
  // in which case the field must be left exactly as it was found.
  const restore=()=>{
   if(promptPickup||promptDestination){setPickup(promptPickup);setDestination(promptDestination);setFrom(null);setTo(null);setReview(null);setApproved(false);setBookingId("");return Boolean(promptPickup);}
   const raw=sessionStorage.getItem(draftKey);if(!raw)return false;
   const draft=JSON.parse(raw);if(Date.now()-draft.savedAt>3600000)return false;
   if(!draft.from||!draft.to)return false;
   setFrom(draft.from);setTo(draft.to);setPickup(draft.from.address);setDestination(draft.to.address);
   setPickupInstructions(typeof draft.pickupInstructions==="string"?draft.pickupInstructions.slice(0,500):"");setDropoffInstructions(typeof draft.dropoffInstructions==="string"?draft.dropoffInstructions.slice(0,500):"");
   if(["go","comfort","xl","black","moto"].includes(draft.product))setProduct(draft.product);
   return true;
  };
  let claimed=true;
  try{claimed=restore();}catch{claimed=false;/* Optional draft recovery */}
  setAutoPickup(!claimed);
 },0);return()=>clearTimeout(timer);},[service,promptPickup,promptDestination,draftKey]);
 function saveRoute(){try{sessionStorage.setItem(draftKey,JSON.stringify({from,to,product,pickupInstructions,dropoffInstructions,savedAt:Date.now()}));}catch{/* Optional draft recovery */}}
 async function request(path:string,body:object,signal?:AbortSignal){
  saveRoute();
  const res=await apiFetch(path,{method:"POST",body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000)});const data=await res.json();
  if(!ownerCurrent()||signal?.aborted)throw new DOMException("Request superseded","AbortError");
  if(!res.ok){if(res.status===401)setLogin(true);throw new TransportRequestError(data.error||"Please try again.",res.status,data.code);}return data;
 }
 async function quote(){if(!from||!to||busy||uncertain||!recoveryReady||!ownerCurrent())return;const controller=new AbortController();quoteRequest.current=controller;setBusy(true);setError("");setLogin(false);try{
  const data=await request("/api/transport/quote",{service,productId:product,pickup:from,dropoff:to,pickupInstructions:service==="RIDE"?pickupInstructions||undefined:undefined,dropoffInstructions:service==="RIDE"?dropoffInstructions||undefined:undefined,...(service==="DELIVERY"?{parcel:{...parcelDraft,policyVersion:parcelPolicy?.version||""}}:{})},controller.signal);
  if(controller.signal.aborted||quoteRequest.current!==controller)return;
  setReview({quote:data.quote,token:data.token});
  // Payment retry belongs to the quote that created its request. A refreshed
  // fare needs a new request before checkout can charge that reviewed fare.
  setBookingId("");
  setOptions(Array.isArray(data.options)?data.options:null);
  setApproved(false);
 }catch(e){if(!controller.signal.aborted&&active.current)setError(e instanceof Error?e.message:"Quote unavailable");}finally{if(quoteRequest.current===controller){quoteRequest.current=null;if(active.current)setBusy(false);}}}
 async function confirm(){
  if(!review||!approved||busy||confirmBusy.current||uncertain||!recoveryReady||!ownerCurrent())return;
  if(!bookingId&&review.quote.expiresAt<=Date.now()){setApproved(false);setError("This fare has expired. Get a fresh fare before confirming.");return;}
  confirmBusy.current=true;setBusy(true);setConfirming(true);setError("");
  let pendingConfirmation=false;
  try{
   if(!bookingId){if(!userId)throw new Error("Sign in before confirming.");saveTransportRecovery(localStorage,userId,review.quote.id);setRecoveryId(review.quote.id);pendingConfirmation=true;}
   const result=bookingId?{bookingId,paymentStatus:"UNPAID"}:await request("/api/transport/confirm",{token:review.token,confirmed:true});
   if(!ownerCurrent())return;
   if(result.bookingId!=="trip_"+review.quote.id)throw new Error("The original request could not be verified.");
   pendingConfirmation=false;setBookingId(result.bookingId);
   if(userId&&(recoveryId!==null||!bookingId)){clearTransportRecovery(localStorage,userId!,review.quote.id);setRecoveryId(null);setUncertain(false);}
   if(result.paymentStatus==="PAID"){window.location.assign("/track/"+result.bookingId);return;}
   const payment=await request("/api/checkout",{bookingId:result.bookingId,provider:"auto"});
   const url=safeCheckoutUrl(payment.url,payment.provider);
   window.location.assign(url);
  }catch(e){if(ownerCurrent()){
   if(pendingConfirmation){
    // A rejection describes this HTTP attempt only. An earlier request with
    // the same quote may still commit, including after this token expires.
    setUncertain(true);setApproved(false);
    setError("The response was interrupted. Check the original request before confirming another trip.");
   }else setError(e instanceof Error?e.message:"Request failed");
  }}finally{confirmBusy.current=false;if(ownerCurrent()){setBusy(false);setConfirming(false);}}
 }
 function applyRecoveryReview(data:unknown,expectedQuote:string){
  if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("The review response could not be verified. Your original reference is still saved.");
  const value=data as Record<string,unknown>;
  if(value.quoteId!==expectedQuote||typeof value.checkedAt!=="string"||!Number.isFinite(Date.parse(value.checkedAt)))throw new Error("The review response could not be verified. Your original reference is still saved.");
  if(value.state==="BOOKED"){
   const booking=value.booking as {id?:unknown;type?:unknown}|undefined;
   if(!booking||booking.id!==`trip_${expectedQuote}`||!["RIDE","DELIVERY"].includes(String(booking.type)))throw new Error("The original request could not be verified.");
   clearTransportRecovery(localStorage,userId!,expectedQuote);setRecoveryId(null);setUncertain(false);setBookingId(booking.id as string);setReview(null);setApproved(false);setReviewNotice("");
   setError("Your original request was found. Open it below to review its current payment and journey status.");return;
  }
  if(value.state==="DEFINITIVELY_NOT_CREATED"){
   const id=(v:unknown)=>typeof v==="string"&&/^[a-zA-Z0-9_-]{1,160}$/.test(v);
   if(!id(value.requestId)||!id(value.resolutionId)||typeof value.resolvedAt!=="string"||!Number.isFinite(Date.parse(value.resolvedAt)))throw new Error("The review decision could not be verified. Your original reference is still saved.");
   clearTransportRecovery(localStorage,userId!,expectedQuote);setRecoveryId(null);setUncertain(false);setBookingId("");setReview(null);setApproved(false);setOptions(null);setReviewNotice("");
   setError("The team closed the original confirmation without creating a trip. Get a fresh fare and review it before making another request.");return;
  }
  if(value.state==="PENDING_REVIEW"){
   setReviewNotice("Your request is waiting for review. Check again for the outcome. No booking or payment is confirmed here.");return;
  }
  if(value.state!=="NOT_REQUESTED")throw new Error("The review response could not be verified. Your original reference is still saved.");
  throw new Error("The original request cannot be verified yet. Check Orders, retry this check or ask the team to review it. No new request was sent.");
 }
 async function requestRecoveryReview(){
  if(!recoveryId||!recoveryReady||busy||!ownerCurrent())return;
  const quoteId=recoveryId;setBusy(true);setError("");
  try{const data=await request("/api/transport/recovery",{quoteId});if(ownerCurrent())applyRecoveryReview(data,quoteId);}
  catch(e){if(ownerCurrent())setError(e instanceof Error?e.message:"The review request could not be confirmed. Your original reference is still saved.");}
  finally{if(ownerCurrent())setBusy(false);}
 }
 async function recover(){
  if(!recoveryId||!recoveryReady||busy||!ownerCurrent())return;
  setBusy(true);setError("");const expected="trip_"+recoveryId;
  try{
   const res=await apiFetch("/api/bookings/"+encodeURIComponent(expected),{cache:"no-store",signal:AbortSignal.timeout(15000)});const data=await res.json();
   if(!ownerCurrent())return;
   if(res.status===404){
    const response=await apiFetch("/api/transport/recovery?quoteId="+encodeURIComponent(recoveryId),{cache:"no-store",signal:AbortSignal.timeout(15000)});const status=await response.json();
    if(!ownerCurrent())return;
    if(!response.ok)throw new Error("The original request cannot be verified yet. Check Orders or retry this check. No new request was sent.");
    applyRecoveryReview(status,recoveryId);return;
   }
   if(!res.ok||data.booking?.id!==expected)throw new Error("The original request cannot be verified yet. Check Orders or retry this check. No new request was sent.");
   clearTransportRecovery(localStorage,userId!,recoveryId);setRecoveryId(null);setUncertain(false);setBookingId(expected);setReview(null);setApproved(false);
   setError("Your original request was found. Open it below to review its current payment and journey status.");
  }catch(e){if(ownerCurrent())setError(e instanceof Error?e.message:"The original request could not be checked. No new request was sent.");}
  finally{if(ownerCurrent())setBusy(false);}
 }
 const prices=options?.length?Object.fromEntries(options.map(o=>[o.productId,o.totalCents])):null;
 /**
  * The tier a signed, payable quote exists for. Only ever the tier that quote
  * was actually issued against, so the confirmed fare cannot be attributed to a
  * card it was not issued for.
  */
 const quotedId=review?review.quote.productId:null;
 const expired=Boolean(review&&review.quote.expiresAt<=now&&!bookingId);
 const selectedName=getRideProduct(product)?.name??"this ride";
 const needsFare=service==="RIDE"&&Boolean(prices)&&quotedId!==product;
 const cta=busy?"Working…":needsFare?"Get fare for "+selectedName:quotedId===product?"Refresh fare":"Get route & fare";
 return <AppShell><main id="main-content" className="container-app pb-24">
  <div className="page-intro">
   <span className="eyebrow">{service==="RIDE"?"YOUR NEXT JOURNEY":"FROM HERE TO THERE"}</span>
   <h1>{service==="RIDE"?"Where to next?":"Send a parcel."}</h1>
   <p>Choose your route. Review the fare. Follow your General — {GENERAL_MEANS} — from pickup to arrival.</p>
  </div>
  <div className="ride-layout">
   <section className="surface-panel min-w-0 p-5 sm:p-8"><div className="space-y-5">
    {service==="RIDE"&&<nav aria-label="Ride booking progress" className="rounded-xl border border-border p-3"><ol className="grid grid-cols-3 gap-2 text-center text-xs sm:text-sm"><li aria-current={!from||!to?"step":undefined} className={!from||!to?"font-semibold text-primary":"text-muted"}>1. Route</li><li aria-current={from&&to&&!review?"step":undefined} className={from&&to&&!review?"font-semibold text-primary":"text-muted"}>2. Fare</li><li aria-current={review?"step":undefined} className={review?"font-semibold text-primary":"text-muted"}>3. Confirm</li></ol></nav>}
    {uncertain&&<div className="noah-review space-y-3" role="status"><p>An original request needs checking before another trip can be confirmed. This reference stays here if you reload.</p>{recoveryId&&<div className="flex flex-wrap gap-3"><button type="button" className="action-secondary" disabled={busy||!recoveryReady} onClick={()=>void recover()}>Check original request</button><button type="button" className="action-secondary" disabled={busy||!recoveryReady} onClick={()=>void requestRecoveryReview()}>Ask the team to review</button></div>}<p className="text-sm text-muted">If no trip exists, the team can close this original confirmation so you can review a new fare. An existing trip will stay in your orders.</p>{reviewNotice&&<p className="text-sm">{reviewNotice}</p>}<Link className="text-link" href="/orders">Check Orders</Link></div>}
    {(promptPickup||promptDestination)&&<p role="status" className="text-sm text-primary">Your ride request is started. Select the matching address below and confirm your pickup to get a fare.</p>}

    {/* The two ends of one journey, joined, rather than two unrelated fields. */}
    <fieldset className="min-w-0" disabled={confirming}>
     <legend className="sr-only">Your route</legend>
     <div className="route-rail">
     <span className="route-rail-track" aria-hidden><i className="route-dot-from"/><i className="route-line"/><i className="route-dot-to"/></span>
     <div className="route-rail-fields">
      <AddressSearch autoLocate={autoPickup} searchOnLoad={!!promptPickup} label="Pickup" value={pickup} onChange={v=>{if(confirming)return;setPickup(v);setFrom(null);resetRoute();}} onSelect={p=>{if(confirming)return;setFrom(p);resetRoute();}} placeholder="Choose a pickup address"/>
      <AddressSearch allowCurrentLocation={false} searchOnLoad={!!promptDestination} label="Destination" value={destination} onChange={v=>{if(confirming)return;setDestination(v);setTo(null);resetRoute();}} onSelect={p=>{if(confirming)return;setTo(p);resetRoute();}} placeholder="Choose a destination"/>
     </div>
     </div>
    </fieldset>
    {service==="RIDE"?<><button type="button" className="action-secondary w-full" aria-expanded={routeDetailsOpen} aria-controls="ride-route-details" onClick={()=>setRouteDetailsOpen(value=>!value)}>{routeDetailsOpen?"Hide pickup and destination notes":"Add pickup landmark or destination notes (optional)"}</button><div id="ride-route-details" hidden={!routeDetailsOpen} className="space-y-3"><details className="rounded-xl border border-border p-3"><summary className="min-h-11 cursor-pointer py-3 text-sm text-muted">Pickup landmark or directions (optional)</summary><label className="block text-sm text-muted"><span className="sr-only">Pickup landmark or directions (optional)</span><textarea className="input-field mt-2" maxLength={500} disabled={busy} value={pickupInstructions} onChange={e=>{setPickupInstructions(e.target.value);reset();}} placeholder="For example, wait at the clinic entrance"/></label></details>
    <details className="rounded-xl border border-border p-3"><summary className="min-h-11 cursor-pointer py-3 text-sm text-muted">Destination directions (optional)</summary><label className="block text-sm text-muted"><span className="sr-only">Destination directions (optional)</span><textarea className="input-field mt-2" maxLength={500} disabled={busy} value={dropoffInstructions} onChange={e=>{setDropoffInstructions(e.target.value);reset();}}/></label></details></div></>:<ParcelFields value={parcelDraft} policy={parcelPolicy} disabled={busy} onChange={next=>{setParcelDraft(next);reset();}}/>}

    {service==="RIDE"&&<div className="space-y-2">
     <p className="text-sm text-muted">Ride option</p>
     <RideOptions selected={product} onSelect={id=>{setProduct(id);reset();}} prices={prices} quotedId={quotedId} disabled={busy}/>
    </div>}
    {service==="DELIVERY"&&<p className="text-sm text-muted">For ordinary parcels only. The sender provides a pickup code; the recipient provides a delivery code. Arrange for both to be available.</p>}

    <button className="action-primary w-full" disabled={!recoveryReady||uncertain||!from||!to||busy||service==="DELIVERY"&&(!parcelPolicy?.enabled||!parcelDraft.policyAccepted)} onClick={()=>void quote()}>{cta}</button>
    {needsFare&&<p className="text-xs text-muted">Every fare above is priced off your measured route. {selectedName} needs a confirmed fare of its own before you can request it.</p>}

    {review&&quotedId===product&&<div className="noah-review">
     <h2 className="text-xl">{review.quote.testMode?"Test fare":"Confirmed fare"} {formatZar(review.quote.totalCents/100)}</h2>
     <p>{review.quote.route.distanceKm.toFixed(1)} km · Road travel estimate {Math.ceil(review.quote.route.durationMin)} min</p>
     {review.quote.fare&&<FareBreakdown fare={review.quote.fare} distanceKm={review.quote.route.distanceKm}/>}
     <p>{review.quote.availableDrivers} nearby available General{review.quote.availableDrivers===1?"":"s"}. Assignment is confirmed only when a General accepts.</p>
     {!review.quote.availableDrivers&&<p className="text-sm text-muted">No nearby General is currently available. Refresh your quote after a General goes online.</p>}
     <p role="status" className="text-sm">{expired?"Fare expired. Get a fresh fare before confirming.":`Fare expires at ${new Date(review.quote.expiresAt).toLocaleTimeString("en-ZA",{hour:"2-digit",minute:"2-digit"})}.`} {review.quote.testMode?"Test payment mode; no real payment will be collected.":""}</p>
     <label className="noah-confirm"><input type="checkbox" disabled={busy} checked={approved} onChange={e=>setApproved(e.target.checked)}/>I approve this route and fare and want to request {service==="RIDE"?"a ride":"parcel delivery"}.</label>
     <button className="action-primary w-full" disabled={!recoveryReady||uncertain||!approved||busy||expired||!review.quote.availableDrivers} onClick={()=>void confirm()}>{busy?"Opening checkout…":bookingId?"Retry payment":"Confirm & continue to payment"}</button>
    </div>}

    {error&&<p role="alert" className="text-danger text-sm">{error}</p>}
    {login&&<Link onClick={saveRoute} className="text-link" href={`/auth/sign-in?next=${service==="RIDE"?"/ride":"/delivery"}`}>Sign in to continue</Link>}
    {bookingId&&<Link className="text-link" href={`/track/${bookingId}`}>View your request and payment status</Link>}
   </div></section>
   <aside className="order-first min-w-0 lg:order-last">
    <fieldset disabled={busy} className="flex flex-wrap gap-3 mb-3 text-sm"><legend className="text-muted mb-2">Adjust an address pin (optional)</legend><button type="button" className="action-secondary" disabled={pickup.trim().length<3} aria-pressed={pinTarget==="pickup"} onClick={()=>setPinTarget(pinTarget==="pickup"?null:"pickup")}>Pin pickup</button><button type="button" className="action-secondary" disabled={destination.trim().length<3} aria-pressed={pinTarget==="destination"} onClick={()=>setPinTarget(pinTarget==="destination"?null:"destination")}>Pin destination</button></fieldset>
    {pinTarget&&<p className="text-sm text-muted mb-3">Click the map or move it and use its centre to confirm the {pinTarget} pin. Keep the written address and landmark accurate.</p>}
    <LiveMap pickup={from||undefined} dropoff={to||undefined} routeCoords={review?.quote.route.geometry.coordinates} height={460} onPin={pinTarget&&!busy?point=>{const address=(pinTarget==="pickup"?pickup:destination).trim();if(address.length<3)return;const place={...point,address};if(pinTarget==="pickup")setFrom(place);else setTo(place);resetRoute();setPinNotice(`Your ${pinTarget} pin is selected. Review the address, landmark and new fare before confirming.`);setPinTarget(null);}:undefined}/>
    {pinNotice&&<p role="status" className="text-sm text-muted mt-3">{pinNotice}</p>}
    <p className="text-sm text-muted mt-4">Track actual driver location and order status after assignment. GPS updates require the General’s device to stay connected.</p>
   </aside>
  </div>
 </main></AppShell>;
}


export function TransportRequest({service}:{service:"RIDE"|"DELIVERY"}){const userId=useSession(s=>s.userId);return <Suspense fallback={<p className="p-8">Preparing your route…</p>}><TransportRequestForm key={`${service}:${userId}`} service={service}/></Suspense>;}
