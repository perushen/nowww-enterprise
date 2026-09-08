"use client";
import { useEffect, useId, useRef, useState } from "react";
import { getMapboxToken, isMapboxConfigured } from "@/lib/mapbox";
type Place={address:string;lat:number;lng:number};
type Suggestion={id:string;place_name:string;center:[number,number]};
type Props={label:string;value:string;onChange:(value:string)=>void;onSelect?:(place:Place)=>void;placeholder?:string;searchOnLoad?:boolean};
export function AddressSearch({label,value,onChange,onSelect,placeholder,searchOnLoad=false}:Props){
 const id=useId(),selected=useRef("");
 const [suggestions,setSuggestions]=useState<Suggestion[]>([]),[focused,setFocused]=useState(false),[active,setActive]=useState(-1),[status,setStatus]=useState("");
 useEffect(()=>{
   if(!(focused||searchOnLoad)||value.trim().length<3||selected.current===value)return;
   const controller=new AbortController();
   const timer=setTimeout(()=>{void (async()=>{
     const token=getMapboxToken();if(!token){setStatus("Address search is unavailable. Please try again later.");return;}
     setStatus("Finding matching addresses…");
     try{
       const url=new URL("https://api.mapbox.com/geocoding/v5/mapbox.places/"+encodeURIComponent(value.trim())+".json");
       url.searchParams.set("access_token",token);url.searchParams.set("autocomplete","true");url.searchParams.set("limit","5");url.searchParams.set("country","za");
       const res=await fetch(url,{signal:controller.signal});if(!res.ok)throw Error();
       const data=await res.json();if(controller.signal.aborted)return;
       const matches=(Array.isArray(data.features)?data.features:[]).filter((f:Suggestion)=>typeof f.id==="string"&&typeof f.place_name==="string"&&Array.isArray(f.center)&&f.center.length===2&&f.center.every(Number.isFinite));
       setSuggestions(matches);setActive(-1);setStatus(matches.length?"Select the matching address to confirm its location.":"No matching address found. Add a street, suburb or city.");
     }catch{if(!controller.signal.aborted){setSuggestions([]);setStatus("Address search could not connect. Edit the address to retry.");}}
   })();},280);
   return()=>{clearTimeout(timer);controller.abort();};
 },[value,focused,searchOnLoad]);
 function choose(s:Suggestion){selected.current=s.place_name;onChange(s.place_name);onSelect?.({address:s.place_name,lng:s.center[0],lat:s.center[1]});setSuggestions([]);setActive(-1);setStatus("");}
 const visible=suggestions.length>0;
 return <div className="relative space-y-2 text-sm"><label htmlFor={id} className="block text-muted">{label}</label><input id={id} className="input-field" value={value} placeholder={placeholder} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={id+"-options"} aria-activedescendant={active>=0?id+"-option-"+active:undefined} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} onChange={e=>{selected.current="";setSuggestions([]);setActive(-1);setStatus("");onChange(e.target.value);}} onKeyDown={e=>{if(e.key==="Escape"){setSuggestions([]);setActive(-1);}if(visible&&e.key==="ArrowDown"){e.preventDefault();setActive(a=>(a+1)%suggestions.length);}if(visible&&e.key==="ArrowUp"){e.preventDefault();setActive(a=>(a-1+suggestions.length)%suggestions.length);}if(visible&&active>=0&&e.key==="Enter"){e.preventDefault();choose(suggestions[active]);}}}/>
 {visible&&<ul id={id+"-options"} role="listbox" aria-label={label+" matches"} className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-foreground/15 bg-bg p-1 shadow-xl">{suggestions.map((s,i)=><li key={s.id} id={id+"-option-"+i} role="option" aria-selected={active===i}><button type="button" className="w-full rounded-lg px-3 py-3 text-left hover:bg-primary/10" onMouseDown={e=>e.preventDefault()} onClick={()=>choose(s)}>{s.place_name}</button></li>)}</ul>}
 {status&&<p role="status" className="text-xs text-muted">{status}</p>}{!isMapboxConfigured()&&!status&&<p className="text-xs text-muted">Address suggestions are currently unavailable.</p>}
 </div>;
}
