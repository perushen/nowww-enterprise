"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Crosshair } from "lucide-react";
import { COARSE_FIX_METRES, LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import { getMapboxToken, isMapboxConfigured } from "@/lib/mapbox";
type Place={address:string;lat:number;lng:number};
type Suggestion={id:string;place_name:string;center:[number,number]};
type Props={label:string;value:string;onChange:(value:string)=>void;onSelect?:(place:Place)=>void;placeholder?:string;searchOnLoad?:boolean;
 /** Off where standing here does not answer the question, e.g. a ride destination. */
 allowCurrentLocation?:boolean;
 /**
  * Fill this field from the device on load, when permission is already held.
  *
  * For the field where the answer is almost always "here": a ride pickup. It
  * never prompts -- see autoLocate below for why -- and never overwrites
  * something already in the field.
  */
 autoLocate?:boolean};
export function AddressSearch({label,value,onChange,onSelect,placeholder,searchOnLoad=false,allowCurrentLocation=true,autoLocate=false}:Props){
 const id=useId(),selected=useRef("");
 /** Tried once per mount, whatever the answer was. */
 const autoTried=useRef(false);
 const field = useRef<HTMLInputElement>(null);
 const locationRevision = useRef(0);
 const [suggestions,setSuggestions]=useState<Suggestion[]>([]),[focused,setFocused]=useState(false),[active,setActive]=useState(-1),[status,setStatus]=useState("");
 const [locating,setLocating]=useState(false);
 /**
  * Ask the device where it is. Only ever on a press.
  *
  * Offered only where the answer is genuinely this field: a delivery address,
  * a ride pickup, a merchant pinning their own door. A ride DESTINATION turns
  * it off, because where you are standing is where you are leaving from.
  */
 function cancelLocation() {
   locationRevision.current++;
   setLocating(false);
 }

 async function pinCurrentLocation(){
   const revision = ++locationRevision.current;
   const initialValue = field.current?.value;
   const current = () => revision === locationRevision.current && field.current !== null &&
     field.current.value === initialValue && !field.current.matches(":disabled");
   setLocating(true);setStatus("Asking your device for its location…");setSuggestions([]);
   try{
     const found=await locateDevice();
     if (!current()) return;
     selected.current=found.address;onChange(found.address);onSelect?.({address:found.address,lat:found.lat,lng:found.lng});
     // Said plainly: a two kilometre fix will send a driver to the wrong street.
     setStatus(found.accuracy&&found.accuracy>COARSE_FIX_METRES
       ? "Located to within about "+Math.round(found.accuracy)+"m, which may not be your door. Check the address and edit it if needed."
       : "Using your current location. Edit the address if this is not the right spot.");
   }catch(e){
     if (current()) setStatus(e instanceof LocateError?e.message:locateMessage("unavailable"));
   }finally{
     if (revision === locationRevision.current && field.current) {
       setLocating(false);
       if (field.current.value !== initialValue && selected.current !== field.current.value) setStatus("");
     }
   }
 }


 /**
  * Fill the pickup in without being asked, when that costs the person nothing.
  *
  * A ride pickup is almost always where the phone is, so making someone type it
  * is the wrong default. What this deliberately does NOT do is prompt: it asks
  * the Permissions API first and only reads the device when permission is
  * already granted, so a first visit is never met with a browser dialog before
  * anyone has said what they want. After one press of "Use my location", every
  * later visit fills itself in.
  *
  * Three things it refuses to do, because each of them would be the feature
  * fighting the person:
  *   - overwrite a field that already has something in it, including a restored
  *     draft or a pickup passed in the URL;
  *   - run twice in a mount;
  *   - lock the field. The address stays editable and typing clears the pin, so
  *     an automatic answer is a starting point and never a decision.
  *
  * Safari does not implement Permissions for geolocation, so the query throws
  * and this does nothing there -- the press still works.
  *
  * TIMING. The caller is responsible for not switching this on until it knows
  * the field should be empty. The ride form restores a saved route in a
  * setTimeout, so a mount-time decision here would race it: locateDevice takes
  * a few hundred milliseconds, the draft would land first, and the device
  * address would then overwrite the route the person had saved. So the ride form
  * turns this on only once it has established there is no draft and no pickup in
  * the URL. The value check below is the second line of defence, not the first.
  */
 useEffect(()=>{
   if(!autoLocate||!allowCurrentLocation||autoTried.current)return;
   if(value.trim()||selected.current||locating)return;
   autoTried.current=true;
   const revision = locationRevision.current;
   void (async()=>{
     try{
       const permission=await navigator.permissions?.query({name:"geolocation" as PermissionName});
       if(permission?.state!=="granted" || revision !== locationRevision.current ||
          !field.current || field.current.value.trim() || field.current.matches(":disabled")) return;
     }catch{return;/* Permissions unsupported: leave it to the press. */}
     await pinCurrentLocation();
   })();
 // pinCurrentLocation is recreated on every render and cannot usefully be a
 // dependency; autoTried is what makes this run once.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[autoLocate,allowCurrentLocation,value,locating]);

 useEffect(()=>{
   if(!(focused||searchOnLoad)||value.trim().length<3||selected.current===value||locating)return;
   const controller=new AbortController();
   const timer=setTimeout(()=>{void (async()=>{
     const token=getMapboxToken();if(!token){setStatus("Address search is unavailable. Please try again later.");return;}
     setStatus("Finding matching addresses…");
     try{
       const url=new URL("https://api.mapbox.com/geocoding/v5/mapbox.places/"+encodeURIComponent(value.trim())+".json");
       url.searchParams.set("access_token",token);url.searchParams.set("autocomplete","true");url.searchParams.set("limit","5");url.searchParams.set("country","za");
       const res=await fetch(url,{signal:controller.signal});if(!res.ok)throw Error();
       const data=await res.json();if(controller.signal.aborted)return;
       const matches=(Array.isArray(data?.features)?data.features:[]).filter((f:Suggestion|null)=>f&&typeof f.id==="string"&&typeof f.place_name==="string"&&Array.isArray(f.center)&&f.center.length===2&&f.center.every(Number.isFinite)&&Math.abs(f.center[0])<=180&&Math.abs(f.center[1])<=90);
       setSuggestions(matches);setActive(-1);setStatus(matches.length?"Select the matching address to confirm its location.":"No matching address found. Add a street, suburb or city.");
     }catch{if(!controller.signal.aborted){setSuggestions([]);setStatus("Address search could not connect. Edit the address to retry.");}}
   })();},280);
   return()=>{clearTimeout(timer);controller.abort();};
 },[value,focused,searchOnLoad,locating]);

 function choose(s:Suggestion){cancelLocation();selected.current=s.place_name;onChange(s.place_name);onSelect?.({address:s.place_name,lng:s.center[0],lat:s.center[1]});setSuggestions([]);setActive(-1);setStatus("");}
 const visible=suggestions.length>0;
 return <div className="relative space-y-2 text-sm"><div className="flex items-center justify-between gap-3"><label htmlFor={id} className="block text-muted">{label}</label>{allowCurrentLocation&&<button type="button" className="location-chip" onClick={()=>void pinCurrentLocation()} disabled={locating}><Crosshair size={13} aria-hidden />{locating?"Locating…":"Use my location"}</button>}</div><input ref={field} id={id} className="input-field" value={value} placeholder={placeholder} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={id+"-options"} aria-activedescendant={active>=0?id+"-option-"+active:undefined} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} onChange={e=>{cancelLocation();selected.current="";setSuggestions([]);setActive(-1);setStatus("");onChange(e.target.value);}} onKeyDown={e=>{if(e.key==="Escape"){setSuggestions([]);setActive(-1);}if(visible&&e.key==="ArrowDown"){e.preventDefault();setActive(a=>(a+1)%suggestions.length);}if(visible&&e.key==="ArrowUp"){e.preventDefault();setActive(a=>(a-1+suggestions.length)%suggestions.length);}if(visible&&active>=0&&e.key==="Enter"){e.preventDefault();choose(suggestions[active]);}}}/>
 {visible&&<ul id={id+"-options"} role="listbox" aria-label={label+" matches"} className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-foreground/15 bg-bg p-1 shadow-xl">{suggestions.map((s,i)=><li key={s.id} id={id+"-option-"+i} role="option" aria-selected={active===i}><button type="button" className="w-full rounded-lg px-3 py-3 text-left hover:bg-primary/10" onMouseDown={e=>e.preventDefault()} onClick={()=>choose(s)}>{s.place_name}</button></li>)}</ul>}
 {status&&<p role="status" className="text-xs text-muted">{status}</p>}{!isMapboxConfigured()&&!status&&<p className="text-xs text-muted">Address suggestions are currently unavailable.</p>}
 </div>;
}
