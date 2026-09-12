"use client";
import { promptHref } from "@/lib/ride/intent";
import { PolishedIcon } from "@/components/ui/polished-icon";
import { NoahMark } from "@/components/site/noah-mark";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, ShoppingBag, Car, Package, Heart, MapPin, Crosshair, CornerDownLeft, SlidersHorizontal, Check, Store, Route } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import { useSession } from "@/lib/store";

const starters = [{ icon: ShoppingBag, text: "Plan dinner for tonight", note: "Food & groceries" }, { icon: Car, text: "Help me plan an airport ride", note: "Getting there" }, { icon: Package, text: "I need to send a parcel", note: "Everyday errands" }];
const categories = [{ icon: ShoppingBag, name: "Food & groceries", detail: "A little less on your list.", href: "/feed", color: "peach" }, { icon: Car, name: "Rides", detail: "Your next place to be.", href: "/ride", color: "blue" }, { icon: Heart, name: "Beauty & care", detail: "Everyday essentials.", href: "/category/beauty", color: "rose" }, { icon: Package, name: "Send a parcel", detail: "From here to there.", href: "/order?type=DELIVERY", color: "mint" }];
export function IntentHome() {
  const router = useRouter();
  const [intent, setIntent] = useState("");
  const [composerFocused, setComposerFocused] = useState(false);
  const suggestion = useRotatingSuggestion(composerFocused || intent.length > 0);
  const [location, setLocation] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState("");
  const [saved, setSaved] = useState(false);
  const setProfile = useSession((s) => s.setProfile);
  function start(value: string) { if (value.trim()) router.push(promptHref(value)); }
  return <AppShell><main id="main-content" className="home-content container-app">
    <div className="home-utility"><span className="eyebrow"><span className="tiny-mark" /> YOUR EVERYDAY, REIMAGINED</span><button className="location-button" onClick={() => setLocationOpen(!locationOpen)} aria-expanded={locationOpen}><MapPin size={15} />{saved ? location : "Set your location"}<span>+</span></button></div>
    {locationOpen && <form className="location-sheet surface-panel" onSubmit={(e) => { e.preventDefault(); if (location.trim()) { setProfile({ city: location.trim() }); setSaved(true); setLocationOpen(false); } }}><label htmlFor="home-location">Where should we look?</label><div className="flex gap-2"><input className="input-field" id="home-location" value={location} onChange={(e) => setLocation(e.target.value)} required placeholder="Enter a city or area" /><button className="action-primary">Save</button></div><button type="button" className="location-chip mt-3" disabled={locating} onClick={()=>{setLocating(true);setLocateNote("");void locateDevice().then(found=>{setLocation(found.area||found.address);setLocateNote(found.area?"":"We could not name your area, so the full address is shown. Edit it if you prefer.");}).catch(e=>setLocateNote(e instanceof LocateError?e.message:locateMessage("unavailable"))).finally(()=>setLocating(false));}}><Crosshair size={13} aria-hidden />{locating?"Locating…":"Use my location"}</button>{locateNote&&<p role="status" className="text-sm text-muted">{locateNote}</p>}<p className="text-sm text-muted">Your location helps you browse. Availability is confirmed separately for each request.</p></form>}
    <section className="home-heading fade-up"><h1>What do you need<br /><span>done?</span></h1><p>Anything. Anytime. Anywhere. <br />You bring the need. Noah brings the solution.</p></section>
    <section className="intent-layout fade-up-delay" aria-label="Plan with Noah">
      <div className="intent-panel">
        <div className="intent-panel-top"><div className="agent-identity"><span className="noah-symbol"><NoahMark size={24} strokeWidth={1.5} /></span><div><strong>Meet Noah</strong><span>Your personal planning assistant</span></div></div><span className="quiet-badge">YOU&apos;RE IN CONTROL</span></div>
        <form onSubmit={(e) => { e.preventDefault(); start(intent); }} className="intent-composer"><label htmlFor="home-intent" className="sr-only">Tell Noah what you need</label><textarea id="home-intent" rows={2} placeholder={suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} value={intent} onChange={(e) => setIntent(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); start(intent); } }} /><div className="composer-actions"><span><SlidersHorizontal size={15} /> Your preferences. Your pace.</span><button aria-label="Start planning with Noah" className="send-button" disabled={!intent.trim()}><ArrowUpRight size={22} /></button></div></form>
        <div className="intent-caption"><span><Check size={14} /> Review before taking action</span><span className="keyboard-hint"><CornerDownLeft size={12} /> to start</span></div>
      </div>
      <aside className="ideas-panel"><div className="section-label">A PLACE TO START <span>01 — 03</span></div>{starters.map(({ icon: Icon, text, note }) => <button className="idea-row" key={text} onClick={() => start(text)}><span className="idea-icon"><Icon size={20} strokeWidth={1.5} /></span><span><small>{note}</small><strong>{text}</strong></span><ArrowUpRight size={17} /></button>)}<Link prefetch={false} className="text-link" href="/agent">Make room for something else <ArrowRight size={16} /></Link></aside>
    </section>
    <section className="explore-section"><div className="section-heading"><div><span className="eyebrow">OR, GO YOUR OWN WAY</span><h2>A world of possibilities.</h2></div><Link prefetch={false} href="/feed" className="text-link">Explore the marketplace <ArrowUpRight size={16} /></Link></div><div className="discovery-grid">{categories.map(({ icon: Icon, name, detail, href, color }) => <Link prefetch={false} href={href} className={`discovery-item ${color}`} key={name}><div className="discovery-art"><PolishedIcon icon={Icon} tone={color} /><ArrowUpRight size={19} /></div><h3>{name}</h3><p>{detail}</p></Link>)}</div></section>
    <section className="how-it-works"><div><span className="eyebrow">A LITTLE HELP. A LOT MORE DAY.</span><h2>From “I need” <br />to delivered.</h2></div><ol><li><span>01</span><div><h3>Tell Noah</h3><p>Start with what you need, in your own words.</p></div></li><li><span>02</span><div><h3>Shape your plan</h3><p>Review suggestions. Adjust the details.</p></div></li><li><span>03</span><div><h3>Choose what happens next</h3><p>Check availability and continue when you&apos;re ready.</p></div></li></ol></section>
    <footer className="home-footer"><span>nowww <span className="text-muted">/ Your world, handled.</span></span><div><Link prefetch={false} href="/onboard/merchant"><Store size={15} /> Become a merchant</Link><Link prefetch={false} href="/onboard/driver"><Route size={15} /> Become a General</Link></div></footer>
  </main></AppShell>;
}
