"use client";
import Link from "next/link";
import { CarFront, CircleHelp, MapPin, ShieldCheck } from "lucide-react";
import { ChatOpenButton } from "@/components/chat/chat-open-button";
import { Button } from "@/components/ui/button";
import { pickupHeadline, type PickupState, type TrackingSnapshot } from "@/lib/ride/pickup-tracking";
import css from "./pickup-brief.module.css";

export function PickupBrief(props:{
  id:string;
  driver?:{id?:string;user?:{name?:string};vehicle?:string;plate?:string}|null;
  pickup?:string;
  fare?:string;
  state?:PickupState;
  snapshot:TrackingSnapshot|null;
  testMode:boolean;
  offline:boolean;
  pin?:string;
  refreshing:boolean;
  refreshPin:()=>void;
  pinError?:string;
}){
  const {driver,pickup,state,snapshot,offline,pin}=props;
  const headline=pickupHeadline({snapshot,state,offline,hasPlate:Boolean(driver?.plate),driverId:driver?.id});
  const test=props.testMode||(snapshot?.kind==="data"&&snapshot.data.simulated===true);
  const paused=state==="paused";
  const plate=driver?.plate?.trim();
  const vehicle=driver?.vehicle?.split(" · ").filter(part=>part.replace(/\s+/g,"").toUpperCase()!==plate?.replace(/\s+/g,"").toUpperCase()).join(" · ");
  return <section className={`card-surface ${css.panel}`} aria-label="Passenger pickup">
    <header className={css.head}>
      <div className={css.kicker}>
        <h2 className={css.state}><CarFront size={16} aria-hidden="true"/>{paused ? "Ride on hold" : "General found"}</h2>
        {test&&<span className={css.test}>Test ride</span>}
      </div>
      <div className={css.estimate} data-tone={headline.tone} role="status">
        <h3 className={css.pickupHeadline}>{headline.title}</h3><p>{headline.detail}</p>
      </div>
    </header>
    <div className={css.body}>
      <div className={css.vehicle}>
        <div className={css.identity}><strong>{driver?.user?.name??"Assigned General"}</strong>{vehicle&&<p>{vehicle}</p>}</div>
        {plate&&<div className={css.registration}><span>Registration</span><b className={css.plate}>{plate}</b></div>}
      </div>
      <p className={css.pickup}><MapPin size={17} aria-hidden="true"/><span><span>Meet at</span>{pickup||"Your confirmed pickup point"}</span></p>
      {pin?<div className={css.pin}>
        <span className="text-xs font-semibold">Ride pickup PIN</span>
        <strong>{pin}</strong>
        <p>If the car or General does not match, don’t get in. If they match, show the PIN in person, not in chat.</p>
        <Button className="mt-1 min-h-11" variant="ghost" size="sm" onClick={props.refreshPin} disabled={props.refreshing}>{props.refreshing?"Refreshing PIN…":"Refresh PIN"}</Button>
        {props.pinError&&<p role="alert">{props.pinError}</p>}
      </div>:<div className={css.nextNotice}><ShieldCheck size={16} aria-hidden="true"/><p className={css.next}>{paused?"Do not share a pickup PIN.":!plate?"Wait until you can verify the car and General.":(offline || snapshot?.kind==="offline")?"Reconnect before sharing a pickup PIN.":"If the car or General does not match, don’t get in. Your PIN appears when they’re near pickup."}</p></div>}
    </div>
    <div className={css.actions}>
      {driver&&!paused&&<ChatOpenButton bookingId={props.id} kind="CUSTOMER_DRIVER" label="Message General"/>}
      <Link href="/support"><CircleHelp size={16} aria-hidden="true"/>Pickup help</Link>
    </div>
    {props.fare&&<p className={css.fare}><span>Ride fare</span><strong>{props.fare}</strong></p>}
  </section>;
}
