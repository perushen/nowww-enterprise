"use client";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, CarFront, Check, Compass, ShoppingBag, Sparkles } from "lucide-react";
import { useSession } from "@/lib/store";
import { addGuideStop, GUIDE_STOPS, guideStopForPath, readGuideProgress } from "@/lib/journey-guide";
import { JourneyMeter } from "./journey-meter";
import { LogoHero } from "@/components/site/logo";
import css from "./journey.module.css";

const eventName = "nowww-field-guide";
const storagePrefix="nowww-field-guide-v1:";
const empty = () => "";
const icons={noah:Sparkles,market:ShoppingBag,ride:CarFront};
function keyFor(user: string) { return storagePrefix + (user ? "account:"+user : "guest"); }
function subscribe(listener: () => void) {
  window.addEventListener("storage",listener);
  window.addEventListener(eventName,listener);
  return () => {
    window.removeEventListener("storage",listener);
    window.removeEventListener(eventName,listener);
  };
}
function get(key: string) {
  try { return window.localStorage.getItem(key) ?? ""; }
  catch { return ""; }
}

export function GuideVisitRecorder() {
  const path=usePathname();
  const user=useSession(s=>s.userId);
  const role=useSession(s=>s.role);
  useEffect(()=>{
    if (role && role!=="USER") return;
    const stop=guideStopForPath(path);
    if (!stop) return;
    const key=keyFor(user);
    try {
      const current=get(key),next=addGuideStop(current,stop);
      if (next===current) return;
      window.localStorage.setItem(key,next);
      window.dispatchEvent(new Event(eventName));
    } catch { /* Browsing still works when storage is unavailable. */ }
  },[path,user,role]);
  return null;
}

export function FieldGuide() {
  const user=useSession(s=>s.userId);
  const role=useSession(s=>s.role);
  const raw=useSyncExternalStore(subscribe,()=>get(keyFor(user)),empty);
  const visited=readGuideProgress(raw);
  if (role && role!=="USER") return null;
  const complete=visited.length===GUIDE_STOPS.length;
  return <section className={css.panel} aria-labelledby="nowww-field-guide">
    <div className={css.top}>
      <div>
        <p className={css.kicker}><Compass size={15} aria-hidden="true"/> FIELD GUIDE</p>
        <h2 id="nowww-field-guide" className={css.lockupTitle}><span>Explore</span><LogoHero height={19} /></h2>
        <p className={css.caption}>Try all three without placing an order or booking a ride.</p>
      </div>
      <div className={css.score} data-complete={complete}>
        {complete&&<Check size={16} aria-hidden="true"/>}
        <strong>{visited.length}<span> / {GUIDE_STOPS.length}</span></strong>
        <small>{complete?"Guide complete":"Places explored"}</small>
      </div>
    </div>
    <JourneyMeter value={visited.length} max={GUIDE_STOPS.length} label="Field Guide progress"/>
    <ol className={css.stops}>
      {GUIDE_STOPS.map((stop,i)=>{
        const done=visited.includes(stop.id), Icon=icons[stop.id];
        return <li key={stop.id}>
          <Link href={stop.href} prefetch={false} className={css.stop} data-visited={done}>
            <span className={css.stopIcon}>{done?<Check size={18} aria-hidden="true"/>:<Icon size={18} aria-hidden="true"/>}</span>
            <span className={css.stopWords}><span>{done?"EXPLORED":`STOP 0${i+1}`}</span><strong>{stop.name}</strong><small>{stop.detail}</small></span>
            <ArrowUpRight className={css.arrow} size={17} aria-hidden="true"/>
          </Link>
        </li>;
      })}
    </ol>
    <p className={css.note}>Guide progress is saved on this device. It isn’t rewards credit.</p>
  </section>;
}
