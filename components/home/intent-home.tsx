"use client";
import { PolishedIcon } from "@/components/ui/polished-icon";
import { NoahMark } from "@/components/site/noah-mark";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import { useNoah } from "@/components/agent/use-noah";
import { NoahThread } from "@/components/agent/noah-thread";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUpRight, ShoppingBag, Car, Package, Heart, MapPin, Crosshair, CornerDownLeft, Check, Store, Route, Plus, ChevronDown } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import { momentFor } from "@/lib/context";
import { useSession } from "@/lib/store";
import { GENERAL_MEANS } from "@/lib/terms";
import { ActiveOrder } from "@/components/home/active-order";

const categories = [{ icon: ShoppingBag, name: "Food & groceries", detail: "A little less on your list.", href: "/explore", color: "peach" }, { icon: Car, name: "Rides", detail: "Your next place to be.", href: "/ride", color: "blue" }, { icon: Heart, name: "Beauty & care", detail: "Everyday essentials.", href: "/explore/beauty", color: "rose" }, { icon: Package, name: "Send a parcel", detail: "From here to there.", href: "/order?type=DELIVERY", color: "mint" }];

/**
 * The moment, read on the client only.
 *
 * The home page is prerendered, so the server's idea of "now" is build time.
 * Reading the clock through useSyncExternalStore gives the server an empty
 * snapshot and the browser its real one, with no hydration mismatch and no
 * state set inside an effect. The key changes once a minute at most, so the
 * suggestions do not churn while someone is reading them.
 */
const noSubscription = () => () => {};
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";

export function IntentHome() {
  const [intent, setIntent] = useState("");
  const [composerFocused, setComposerFocused] = useState(false);
  const [location, setLocation] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState("");
  const [saved, setSaved] = useState(false);
  const setProfile = useSession((s) => s.setProfile);
  const city = useSession((s) => s.city);
  const noah = useNoah({ city: city || undefined });
  const working = noah.messages.length > 0 || noah.loading;
  const suggestion = useRotatingSuggestion(composerFocused || intent.length > 0 || working);
  const momentKey = useSyncExternalStore(noSubscription, minuteKey, serverKey);
  const moment = momentKey ? momentFor(new Date(Number(momentKey) * 60_000)) : null;
  const workspace = useRef<HTMLDivElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  // Keep the newest reply in view inside the workspace, without moving the page
  // out from under the person reading it.
  useEffect(() => {
    if (!working) return;
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    threadEnd.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "instant" : "smooth" });
  }, [noah.messages, noah.loading, working]);

  function start(value: string) {
    const text = value.trim();
    if (!text) return;
    setIntent("");
    void noah.send(text);
    // The page stays where it is. The panel the person typed into becomes the
    // conversation; it is only brought fully into view if it had scrolled away.
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    workspace.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "instant" : "smooth" });
  }

  return <AppShell><main id="main-content" className="home-content container-app">
    <div className="home-utility"><span className="eyebrow"><span className="tiny-mark" /> {moment ? moment.greeting.toUpperCase() : "YOUR EVERYDAY, REIMAGINED"}</span><button className="location-button" onClick={() => setLocationOpen(!locationOpen)} aria-expanded={locationOpen} aria-controls="home-location-panel"><MapPin size={16} aria-hidden />{saved ? location : city || "Set your location"}<ChevronDown size={15} aria-hidden /></button></div>
    {locationOpen && <form id="home-location-panel" className="location-sheet surface-panel" onSubmit={(e) => { e.preventDefault(); if (location.trim()) { setProfile({ city: location.trim() }); setSaved(true); setLocationOpen(false); } }}><label htmlFor="home-location">Where should we look?</label><div className="flex gap-2"><input className="input-field" id="home-location" value={location} onChange={(e) => setLocation(e.target.value)} required placeholder="Enter a city or area" /><button className="action-primary">Save</button></div><button type="button" className="location-chip mt-3" disabled={locating} onClick={() => { setLocating(true); setLocateNote(""); void locateDevice().then(found => { setLocation(found.area || found.address); setProfile({ location: { lat: found.lat, lng: found.lng, label: found.area || found.address } }); setLocateNote(found.area ? "" : "We could not name your area, so the full address is shown. Edit it if you prefer."); }).catch(e => setLocateNote(e instanceof LocateError ? e.message : locateMessage("unavailable"))).finally(() => setLocating(false)); }}><Crosshair size={13} aria-hidden />{locating ? "Locating…" : "Use my location"}</button>{locateNote && <p role="status" className="text-sm text-muted">{locateNote}</p>}<p className="text-sm text-muted">We use this to show the stores that can deliver to you.</p></form>}

    <section className={"home-heading fade-up" + (working ? " is-working" : "")}><h1>What do you need<br /><span>done?</span></h1><p>Anything. Anytime. Anywhere. <br />You bring the need. Noah brings the solution.</p></section>

    <ActiveOrder />

    <section className={"intent-layout fade-up-delay" + (working ? " is-working" : "")} aria-label="Plan with Noah">
      <div className={"intent-panel" + (working ? " is-working" : "")} ref={workspace}>
        <div className="intent-panel-top">
          <div className="agent-identity"><span className="noah-symbol"><NoahMark size={24} strokeWidth={1.5} /></span><div><strong>{working ? "Noah" : "Meet Noah"}</strong><span>{working ? "Working on it with you" : "Your personal planning assistant"}</span></div></div>
          {working
            ? <button type="button" className="conversation-new" aria-label="Start again" title="Start again" disabled={noah.loading} onClick={noah.reset}><Plus size={19} /></button>
            : <span className="quiet-badge">YOU&apos;RE IN CONTROL</span>}
        </div>

        {working && (
          <div className="intent-thread" role="log" aria-live="polite" aria-label="Conversation with Noah">
            <NoahThread messages={noah.messages} loading={noah.loading} thinking={noah.thinking} error={noah.error} onRetry={noah.retry} />
            <div ref={threadEnd} />
          </div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); start(intent); }} className="intent-composer">
          <label htmlFor="home-intent" className="sr-only">{working ? "Reply to Noah" : "Tell Noah what you need"}</label>
          <textarea id="home-intent" rows={working ? 1 : 2} placeholder={working ? "Add a detail or ask something else" : suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} value={intent} onChange={(e) => setIntent(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); start(intent); } }} />
          <div className="composer-actions"><span><Check size={15} /> Nothing is ordered until you approve it</span><button aria-label={working ? "Send" : "Start planning with Noah"} className="send-button" disabled={!intent.trim() || noah.loading}><ArrowUpRight size={22} /></button></div>
        </form>
        {!working && <div className="intent-caption"><span><Check size={14} /> Review before taking action</span><span className="keyboard-hint"><CornerDownLeft size={12} /> to start</span></div>}
      </div>

      <aside className="ideas-panel" aria-label="Suggestions for right now">
        <div className="section-label">{moment?.occasion ? moment.greeting.toUpperCase() : "RIGHT NOW"}</div>
        <div className="context-chips">
          {(moment?.intents ?? []).map((text) => (
            <button type="button" className="idea-row" key={text} disabled={noah.loading} onClick={() => start(text)}>
              <span><strong>{text}</strong></span><ArrowUpRight size={17} aria-hidden />
            </button>
          ))}
        </div>
        <Link prefetch={false} className="text-link" href="/agent">Open a full conversation <ArrowRight size={16} /></Link>
      </aside>
    </section>

    <section className="explore-section"><div className="section-heading"><div><span className="eyebrow">OR, GO YOUR OWN WAY</span><h2>A world of possibilities.</h2></div><Link prefetch={false} href="/explore" className="text-link">Explore the marketplace <ArrowUpRight size={16} /></Link></div><div className="discovery-grid">{categories.map(({ icon: Icon, name, detail, href, color }) => <Link prefetch={false} href={href} className={`discovery-item ${color}`} key={name}><div className="discovery-art"><PolishedIcon icon={Icon} tone={color} /><ArrowUpRight size={19} /></div><h3>{name}</h3><p>{detail}</p></Link>)}</div></section>
    <section className="how-it-works"><div><span className="eyebrow">A LITTLE HELP. A LOT MORE DAY.</span><h2>From “I need” <br />to delivered.</h2></div><ol><li><span>01</span><div><h3>Tell Noah</h3><p>Start with what you need, in your own words.</p></div></li><li><span>02</span><div><h3>Shape your plan</h3><p>Review suggestions. Adjust the details.</p></div></li><li><span>03</span><div><h3>Choose what happens next</h3><p>Check availability and continue when you&apos;re ready.</p></div></li></ol></section>
    <footer className="home-footer"><span>nowww <span className="text-muted">/ Your world, handled.</span></span><div><Link prefetch={false} href="/onboard/merchant"><Store size={15} /> Become a merchant</Link><Link prefetch={false} href="/onboard/driver" title={"A General is " + GENERAL_MEANS}><Route size={15} /> Drive or deliver as a General</Link><Link prefetch={false} href="/privacy">Privacy</Link></div></footer>
  </main></AppShell>;
}
