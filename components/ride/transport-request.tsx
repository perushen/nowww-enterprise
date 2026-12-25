"use client";
import { useConfirmationRecovery } from "@/lib/use-confirmation-recovery";
import { definiteInitialRejection } from "@/lib/confirmation-recovery";
import { confirmedBookingId } from "@/lib/web-checkout-review";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { AddressSearch } from "@/components/map/address-search";
import { LiveMap } from "@/components/map/live-map";
import { RideOptions } from "@/components/ride/ride-options";
import { getRideProduct, isActiveRideProductId } from "@/lib/ride/products";
import { FareBreakdown } from "@/components/ride/fare-breakdown";
import { apiFetch, useSession } from "@/lib/store";
import type { FareOption, Place, TransportQuote } from "@/lib/transport";
import { formatZar } from "@/lib/utils";
import { GENERAL_MEANS } from "@/lib/terms";
function TransportRequestForm({service,userId}:{service:"RIDE"|"DELIVERY";userId:string}){
 const recovery=useConfirmationRecovery(userId,"transport");
 const search=useSearchParams();
 const routeDraftKey="nowww-route-"+service+":owner:"+(userId||"guest");
 const promptPickup=search.get("pickup")?.slice(0,300)||"",promptDestination=search.get("destination")?.slice(0,300)||"";
 const [pickup,setPickup]=useState(""),[destination,setDestination]=useState("");
 const [from,setFrom]=useState<Place|null>(null),[to,setTo]=useState<Place|null>(null);
 const [product,setProduct]=useState("go"),[review,setReview]=useState<{quote:TransportQuote;token:string}|null>(null);
 /**
  * What each tier costs on the route that was measured.
  *
  * Kept when the tier changes and dropped when an address does, because these
  * belong to the route rather than to the choice: switching tier must not blank
  * prices that are still correct, and changing an address must not leave
  * prices on screen for a journey nobody asked about.
  */
 const [options,setOptions]=useState<FareOption[]|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[login,setLogin]=useState(false),[approved,setApproved]=useState(false),[bookingId,setBookingId]=useState("");
 const [confirming,setConfirming]=useState(false);
 const [expiredId,setExpiredId]=useState("");
 const expired=!!review&&!bookingId&&expiredId===review.quote.id;
 useEffect(()=>{
  if(!review||bookingId)return;
  const {expiresAt,id}=review.quote;
  const check=()=>{
   if(!Number.isFinite(expiresAt)||Date.now()>=expiresAt){
    setExpiredId(id);
    setOptions(null);
    setApproved(false);
   }
  };
  const timer=setTimeout(check,Math.max(0,expiresAt-Date.now()));
  document.addEventListener("visibilitychange",check);
  return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",check);};
 },[review,bookingId]);
 const quoteRequest=useRef<AbortController|null>(null),active=useRef(true),confirmingRef=useRef(false),accountGeneration=useRef(0);
 useEffect(()=>{active.current=true;const unsubscribe=useSession.subscribe((next,previous)=>{if(next.userId!==previous.userId){accountGeneration.current++;quoteRequest.current?.abort();confirmingRef.current=false;if(active.current){setBusy(false);setConfirming(false);setReview(null);setApproved(false);setBookingId("");}}});return()=>{active.current=false;accountGeneration.current++;quoteRequest.current?.abort();unsubscribe();};},[]);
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
   sessionStorage.removeItem("nowww-route-"+service);
   const raw=sessionStorage.getItem(routeDraftKey);if(!raw)return false;
   const draft=JSON.parse(raw);if(draft.owner!==userId||!Number.isFinite(draft.savedAt)||draft.savedAt>Date.now()||Date.now()-draft.savedAt>3600000)return false;
   if(!draft.from||!draft.to)return false;
   setFrom(draft.from);setTo(draft.to);setPickup(draft.from.address);setDestination(draft.to.address);
   setProduct(isActiveRideProductId(draft.product)?draft.product:"go");
   return true;
  };
  let claimed=true;
  try{claimed=restore();}catch{claimed=false;/* Optional draft recovery */}
  setAutoPickup(!claimed);
 },0);return()=>clearTimeout(timer);},[service,userId,routeDraftKey,promptPickup,promptDestination]);
 function saveRoute(){if(useSession.getState().userId!==userId)return;try{sessionStorage.setItem(routeDraftKey,JSON.stringify({owner:userId,from,to,product,savedAt:Date.now()}));}catch{/* Optional draft recovery */}}
 async function request(path:string,body:object,signal?:AbortSignal,persistDraft=true){
  if(persistDraft)saveRoute();
  const res=await apiFetch(path,{method:"POST",body:JSON.stringify(body),signal});const data=await res.json();
  if(!active.current||signal?.aborted)throw new DOMException("Request superseded","AbortError");
  if(!res.ok){if(res.status===401)setLogin(true);throw new Error(data.error||"Please try again.");}return data;
 }
 async function quote(automatic=false){if(recovery.blocked||!from||!to||busy||quoteRequest.current)return;const controller=new AbortController();quoteRequest.current=controller;setBusy(true);setError("");setLogin(false);
  // Bound only the read-only quote, including a stalled response body. Never
  // automatically replay a metered route lookup or interrupt checkout.
  const deadline=setTimeout(()=>{
   if(!active.current||quoteRequest.current!==controller)return;
   quoteRequest.current=null;
   controller.abort();
   setBusy(false);
   setError("The fare took too long. Your addresses are saved on this screen. Try again.");
  },20000);
  try{
  const data=await request("/api/transport/quote",{service,productId:product,pickup:from,dropoff:to},controller.signal,!automatic);
  if(controller.signal.aborted||quoteRequest.current!==controller)return;
  setReview({quote:data.quote,token:data.token});
  // Payment retry belongs to the quote that created its request. A refreshed
  // fare needs a new request before checkout can charge that reviewed fare.
  setBookingId("");
  setOptions(Array.isArray(data.options)?data.options:null);
  setApproved(false);
 }catch(e){if(!controller.signal.aborted&&active.current)setError(e instanceof Error?e.message:"Quote unavailable");}finally{clearTimeout(deadline);if(quoteRequest.current===controller){quoteRequest.current=null;if(active.current)setBusy(false);}}}
 // The route provider is billed, so wait for two selected addresses, request
 // once per route, and never issue a background lookup for a signed-out visitor.
 // An initial quote also prices the other tiers without more directions calls.
 const autoQuote = useEffectEvent(() => {
  if(!review&&!options&&!quoteRequest.current)void quote(true);
 });
 useEffect(()=>{
  if(recovery.blocked||service!=="RIDE"||!userId||!from||!to)return;
  const timer=setTimeout(()=>autoQuote(),350);
  return()=>clearTimeout(timer);
 },[service,userId,from,to,recovery.blocked]);
 async function confirm(){
  if(recovery.blocked||!review||!approved||busy||confirmingRef.current||!userId||useSession.getState().userId!==userId)return;
  // A backgrounded phone can delay the expiry timer. Keep existing payment retries.
  if(!bookingId&&(expired||!Number.isFinite(review.quote.expiresAt)||Date.now()>=review.quote.expiresAt)){
   setExpiredId(review.quote.id);
   setOptions(null);
   setApproved(false);
   return;
  }
  confirmingRef.current=true;const run=accountGeneration.current;
  const current=()=>active.current&&accountGeneration.current===run&&useSession.getState().userId===userId;
  setBusy(true);setConfirming(true);setError("");
  try{
   const expected="trip_"+review.quote.id;
   let exact=bookingId;
   if(!exact){await recovery.reserve(review.quote.id,current);if(!current())return;const path="/api/transport/confirm";const res=await apiFetch(path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),body:JSON.stringify({token:review.token,confirmed:true})});const data=await res.json();
    if(!current())return;if(!res.ok){if(definiteInitialRejection(res,new URL(path,window.location.origin).href,data)){await recovery.reject(review.quote.id,current);if(current()){setReview(null);setApproved(false);}}throw new Error(data.error||"Could not confirm transport. Check Orders.");}
    exact=confirmedBookingId(res,data,new URL(path,window.location.origin).href,expected);}
   if(exact!==expected)throw new Error("Could not verify the original request.");
   const recovered=await recovery.recover(review.quote.id,current);
   if(current()&&recovered===exact){setBookingId(exact);window.location.assign("/track/"+encodeURIComponent(exact));}
  }catch(e){if(current())setError(e instanceof Error?e.message:"Request failed");}finally{if(current()){confirmingRef.current=false;setBusy(false);setConfirming(false);}}
 }
 async function checkOriginal(){
  if(!recovery.quoteId||busy||confirmingRef.current)return;const run=accountGeneration.current;
  const current=()=>active.current&&accountGeneration.current===run&&useSession.getState().userId===userId;
  confirmingRef.current=true;setBusy(true);setError("");
  try{const id=await recovery.recover(recovery.quoteId,current);if(current())window.location.assign("/track/"+encodeURIComponent(id));}
  catch{if(current())setError("The original request is not verified yet. No new confirmation was sent.");}
  finally{if(current()){confirmingRef.current=false;setBusy(false);setReview(null);setApproved(false);}}
 }
 const prices=!expired&&options?.length?Object.fromEntries(options.map(o=>[o.productId,o.totalCents])):null;
 /**
  * The tier a signed, payable quote exists for. Only ever the tier that quote
  * was actually issued against, so the confirmed fare cannot be attributed to a
  * card it was not issued for.
  */
 const quotedId=review?review.quote.productId:null;
 const selectedName=getRideProduct(product)?.name??"this ride";
 const needsFare=service==="RIDE"&&Boolean(prices)&&quotedId!==product;
 const cta=busy?(confirming?"Confirming request…":"Calculating route and fare…"):expired?"Get a new fare":needsFare?"Get fare for "+selectedName:quotedId===product?"Refresh fare":"Get route & fare";
 return <AppShell reserveMobileDock={service==="RIDE"}><main id="main-content" className="container-app pb-24 transport-screen">
  <div className="page-intro transport-intro">
   <span className="eyebrow">{service==="RIDE"?"REQUEST A TRIP":"PARCEL DELIVERY"}</span>
   <h1>{service==="RIDE"?"Where to next?":"Send a parcel."}</h1>
   <p>{service==="RIDE"?"Select pickup and destination. When signed in, you’ll see a road-route estimate automatically.":"Set your pickup and destination, then review the fare before you request."}</p>
  </div>
  <div className="ride-layout">
   <section className="surface-panel journey-panel" aria-label="Route and fare"><div className="space-y-5">
    {(promptPickup||promptDestination)&&<p role="status" className="text-sm text-primary">Your ride request is started. Select the matching address below and confirm your pickup to get a fare.</p>}

    {/* The two ends of one journey, joined, rather than two unrelated fields. */}
    {recovery.blocked&&<div className="status-note" role="status"><div><p>{recovery.quoteId?"An original ride or parcel request needs checking before you can request another.":"Request recovery is unavailable on this browser."}</p>{recovery.quoteId&&<button type="button" className="action-secondary" disabled={busy} onClick={()=>void checkOriginal()}>Check original request</button>} <Link href="/orders">View Orders</Link></div></div>}
    <fieldset disabled={confirming||recovery.blocked}>
     <legend className="journey-legend">Your route</legend>
     <div className="route-rail">
     <span className="route-rail-track" aria-hidden><i className="route-dot-from"/><i className="route-line"/><i className="route-dot-to"/></span>
     <div className="route-rail-fields">
      <AddressSearch autoLocate={autoPickup} searchOnLoad={!!promptPickup} label="Pickup" value={pickup} onChange={v=>{if(confirming)return;setPickup(v);setFrom(null);resetRoute();}} onSelect={p=>{if(confirming)return;setFrom(p);resetRoute();}} placeholder="Choose a pickup address"/>
      <AddressSearch allowCurrentLocation={false} searchOnLoad={!!promptDestination} label="Destination" value={destination} onChange={v=>{if(confirming)return;setDestination(v);setTo(null);resetRoute();}} onSelect={p=>{if(confirming)return;setTo(p);resetRoute();}} placeholder="Choose a destination"/>
     </div>
     </div>
    </fieldset>

    {service==="RIDE"&&<div className="space-y-2">
     <p className="text-sm text-muted">Ride option</p>
     <RideOptions selected={product} onSelect={id=>{setProduct(id);reset();}} prices={prices} quotedId={quotedId} disabled={busy||recovery.blocked}/>
    </div>}
    {service==="DELIVERY"&&<p className="text-sm text-muted">For ordinary parcels only. The sender provides a pickup code; the recipient provides a delivery code. Arrange for both to be available.</p>}

    <button className="action-primary w-full journey-quote-action" disabled={recovery.blocked||!from||!to||busy} onClick={()=>void quote()}>{cta}</button>
    {busy&&!confirming&&<p role="status" className="text-sm text-muted">Calculating road distance and fare.</p>}
    {needsFare&&<p className="text-xs text-muted">Every fare above is priced off your measured route. {selectedName} needs a confirmed fare of its own before you can request it.</p>}

    {expired&&<p role="status">Your fare expired. Get a new fare for the same addresses and review it before confirming.</p>}
    {!expired&&review&&quotedId===product&&<div className="noah-review">
     <h2 className="text-xl">{review.quote.testMode?"Test fare":"Confirmed fare"} {formatZar(review.quote.totalCents/100)}</h2>
     <p>{review.quote.route.distanceKm.toFixed(1)} km · Road travel estimate {Math.ceil(review.quote.route.durationMin)} min</p>
     {review.quote.fare&&<FareBreakdown fare={review.quote.fare} distanceKm={review.quote.route.distanceKm}/>}
     <p>{review.quote.availableDrivers} nearby available Admiral{review.quote.availableDrivers===1?"":"s"}. Assignment is confirmed only when an Admiral accepts.</p>
     {!review.quote.availableDrivers&&<p className="text-sm text-muted">No nearby Admiral is currently available. Refresh your quote after an Admiral goes online.</p>}
     <p className="text-sm">{bookingId?"Request created.":"Quote valid for 10 minutes."} {review.quote.testMode?"Test payment mode; no real payment will be collected.":""}</p>
     <label className="noah-confirm"><input type="checkbox" disabled={busy} checked={approved} onChange={e=>setApproved(e.target.checked)}/>I approve this route and fare and want to request {service==="RIDE"?"a ride":"parcel delivery"}.</label>
     <button className="action-primary w-full" disabled={recovery.blocked||!approved||busy||!review.quote.availableDrivers} onClick={()=>void confirm()}>{busy?"Confirming request…":bookingId?"Review payment":"Confirm & continue to payment"}</button>
    </div>}

    {error&&<p role="alert" className="text-danger text-sm">{error}</p>}
    {login&&<Link onClick={saveRoute} className="text-link" href={`/auth/sign-in?next=${service==="RIDE"?"/ride":"/delivery"}`}>Sign in to continue</Link>}
    {bookingId&&<Link className="text-link" href={`/track/${bookingId}`}>View your request and payment status</Link>}
   </div></section>
   <aside className="journey-map" aria-label="Route map">
    <div className="journey-map-top"><h2>Route map</h2><span>{review ? "Reviewed route" : "Add pickup and destination"}</span></div>
    <LiveMap pickup={from||undefined} dropoff={to||undefined} routeCoords={review?.quote.route.geometry.coordinates} height={460}/>
    <p className="text-sm text-muted">After assignment, tracking updates while your <span title={GENERAL_MEANS}>Admiral (driver)</span> is connected.</p>
   </aside>
  </div>
 </main></AppShell>;
}


export function TransportRequest({service}:{service:"RIDE"|"DELIVERY"}){const userId=useSession(s=>s.userId);return <Suspense fallback={<p className="p-8">Preparing your route…</p>}><TransportRequestForm key={`${service}:${userId}`} service={service} userId={userId}/></Suspense>;}
