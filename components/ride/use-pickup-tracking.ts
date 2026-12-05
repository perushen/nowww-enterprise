"use client";
import { useEffect,useState } from "react";
import { apiFetch } from "@/lib/store";
import type { TrackingData,TrackingSnapshot } from "@/lib/ride/pickup-tracking";

/** The pickup card and map share one poll. A hidden tab, a lost connection or
 * a response for a different booking cannot keep an old ETA on display. */
export function usePickupTracking(bookingId: string | null, sessionKey: string | null) {
  const key=bookingId ? `${sessionKey ?? "session"}:${bookingId}` : null;
  const [last,setLast]=useState<{ key:string; snapshot:TrackingSnapshot | null } | null>(null);
  useEffect(()=>{
    if(!bookingId || !key)return;
    let live=true;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let request:AbortController|null=null;
    const show=(snapshot:TrackingSnapshot|null)=>{if(live)setLast({key,snapshot});};
    const clear=()=>{request?.abort();request=null;clearTimeout(timer);};
    const visible=()=>document.visibilityState==="visible";
    const poll=async()=>{
      if(!live || !visible() || request)return;
      const controller=new AbortController();
      request=controller;
      const timeout=setTimeout(()=>controller.abort("timeout"),6500);
      try{
        const res=await apiFetch(`/api/drivers/live?bookingId=${encodeURIComponent(bookingId)}`,{cache:"no-store",signal:controller.signal});
        const data=res.ok?await res.json() as TrackingData:null;
        if(request!==controller)return;
        show(data?.booking?.id===bookingId&&data.booking.status==="ASSIGNED" ? {kind:"data",data} : {kind:"unavailable"});
      }catch{
        if(request===controller)show({kind:"offline"});
      }finally{
        clearTimeout(timeout);
        if(request===controller){
          request=null;
          if(live && visible())timer=setTimeout(()=>void poll(),8000);
        }
      }
    };
    const refresh=()=>{clear();show(null);if(visible())void poll();};
    const disconnect=()=>{clear();show({kind:"offline"});};
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("online",refresh);
    window.addEventListener("offline",disconnect);
    void poll();
    return ()=>{
      live=false; clear();
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("online",refresh);
      window.removeEventListener("offline",disconnect);
    };
  },[bookingId,key]);
  return key && last?.key===key ? last.snapshot : null;
}
