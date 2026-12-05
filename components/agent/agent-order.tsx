"use client";
import { NoahCustomerProfile } from "./noah-customer-profile";
import { useEffect, useState, useSyncExternalStore } from "react";
import { NoahMark } from "@/components/site/noah-mark";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import { useNoah } from "@/components/agent/use-noah";
import { useNoahScroll } from "@/components/agent/use-noah-scroll";
import { NoahThread } from "@/components/agent/noah-thread";
import { TakeawayBrief } from "./takeaway-brief";
import { takeawayBriefIndex, takeawayReferenceAnchor } from "@/lib/noah/takeaway-brief-state";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, ArrowRight, Plus, SlidersHorizontal } from "lucide-react";
import { NoahSendControl } from "./noah-composer-controls";
import styles from "./noah-conversation.module.css";
import { useNoahComposer } from "./use-noah-composer";
import { AppShell } from "@/components/site/app-shell";
import { apiFetch, useSession } from "@/lib/store";
import { HELP_NOW, noahWelcome, returningGreeting } from "@/lib/noah-welcome";

export { actionHref } from "@/components/agent/noah-thread";

/**
 * Noah with the whole screen.
 *
 * The same engine as the home page. Rides are no longer diverted to /ride by a
 * pattern match before Noah sees them — that is what put "the airport tomorrow
 * at 6am" into a destination box. Noah reads the request and offers the ride
 * with the place it resolved.
 */
// The clock is read after hydration, as the home page does, so the server's
// time zone never reaches the markup. Until then the welcome has no greeting.
const noSubscription = () => () => {};
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";

export function AgentOrder({ referencePhotoEnabled=false }: { referencePhotoEnabled?:boolean }) {
  const search = useSearchParams();
  const city = useSession((s) => s.city);
  const noah = useNoah({ city: city || undefined });
  const [input, setInput] = useState(search.get("prompt") || "");
  const inputRef = useNoahComposer(input);
  const [budget, setBudget] = useState("");
  const [preferences, setPreferences] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const inConversation = noah.messages.length > 0;
  const suggestion = useRotatingSuggestion(inConversation || composerFocused || input.length > 0 || noah.loading);
  const { scrollRef, onScroll, unread, latest } = useNoahScroll(noah.messages);
  const minute = useSyncExternalStore(noSubscription, minuteKey, serverKey);
  const welcome = minute ? noahWelcome(new Date(Number(minute) * 60_000)) : null;
  const userId = useSession((s) => s.userId);
  const [welcomeBack, setWelcomeBack] = useState<string | null>(null);
  const briefIndex = takeawayBriefIndex(noah.messages, noah.loading);
  const anchor = referencePhotoEnabled ? takeawayReferenceAnchor(noah.messages,noah.loading) : -1;
  const referenceScope = anchor < 0 ? undefined : JSON.stringify([userId,anchor]);
  const takeawayPlan = briefIndex < 0 ? undefined : noah.messages[briefIndex].plan;
  const takeaway = takeawayPlan?.takeaway;

  useEffect(() => useSession.subscribe((next, previous) => {
    if (next.userId === previous.userId) return;
    setInput(""); setBudget(""); setPreferences(false); setWelcomeBack(null);
  }), []);

  // A returning customer is greeted from their own latest order (directive §8).
  // Only an answer scoped to this customer counts, as on the home page.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const controller = new AbortController();
    void apiFetch("/api/bookings?take=10", { cache: "no-store", signal: controller.signal })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (active && userId === useSession.getState().userId && ok && data.scope === "self" && Array.isArray(data.bookings)) setWelcomeBack(returningGreeting(data.bookings));
      })
      .catch(() => { /* the time-of-day greeting still stands */ });
    return () => { active = false; controller.abort(); };
  }, [userId]);


  function send(text = input) {
    if (!text.trim() || noah.loading) return;
    setInput("");
    void noah.send(text, { budget: budget || undefined });
  }

  function reviseMeal(text: string) {
    if (!noah.loading) void noah.send(text);
  }

  return <AppShell fitViewport><main id="main-content" className={"agent-workspace container-app" + (takeaway ? " " + styles.workspaceWithBrief : "")}>
    {takeaway ? <TakeawayBrief brief={takeaway} revision={briefIndex} busy={noah.loading} onRevise={reviseMeal} referenceScope={referenceScope} budgetInclusive={takeawayPlan?.constraints?.budget?.inclusive} /> : <aside className="agent-sidebar"><span className="eyebrow">YOUR PERSONAL ASSISTANT</span><h1>Room for<br />possibility.</h1><p>A little clarity for whatever comes next.</p><button className="action-secondary" onClick={noah.reset} disabled={noah.loading}><Plus size={17} /> New conversation</button><div className="agent-side-note"><span className="noah-symbol"><NoahMark size={24} /></span><h2>Plan with Noah.<br />Decide for yourself.</h2><p>Find listed products, plan a ride or parcel, and review the total before anything is ordered.</p><Link href="/explore" className="text-link">Explore on your own <ArrowRight size={16} /></Link></div></aside>}
    <section className="conversation-panel" aria-label="Noah conversation"><header className="conversation-header"><div className="agent-identity"><span className="noah-symbol small"><NoahMark size={20} /></span><div><strong>Noah</strong><span>Let&apos;s think it through.</span></div></div><span className="quiet-badge">SHOP WITH NOAH</span><button className="conversation-new" aria-label="New conversation" title="New conversation" disabled={noah.loading} onClick={noah.reset}><Plus size={19} /></button></header>
      <div ref={scrollRef} onScroll={onScroll} className={"conversation-scroll" + (!noah.messages.length && !noah.loading && !noah.error ? " is-welcome" : "")} tabIndex={0} role="log" aria-live="polite" aria-relevant="additions text" aria-label="Conversation messages">
        {!noah.messages.length && !noah.loading && <NoahCustomerProfile autoInvite />}
        {!noah.messages.length && !noah.loading && <div className="conversation-welcome"><span className="noah-orb"><NoahMark size={35} strokeWidth={1.2} /></span><h2>{welcome ? <>{userId && welcomeBack ? welcomeBack : welcome.greeting}<br />{welcome.question}</> : <>What do you need<br />done?</>}</h2><p>Tell me what you need. We&apos;ll work out a plan together, and nothing is ordered until you say so.</p><div className="conversation-starters">{(welcome?.starters ?? ["Plan dinner for two", "Get me to the airport", "Send a parcel"]).map((text) => <button key={text} onClick={() => (text === HELP_NOW ? send(text) : setInput(text))}>{text}<ArrowUpRight size={15} /></button>)}</div></div>}
        <NoahThread messages={noah.messages} loading={noah.loading} thinking={noah.thinking} error={noah.error} notice={noah.notice} onRetry={noah.retry} onReviseMeal={reviseMeal} separateBriefIndex={briefIndex} allowStandaloneCashDraft={!budget.trim()} />

      </div>
      {unread && <button type="button" className={styles.latest} onClick={latest}>Read Noah’s latest reply</button>}
      <form className={"conversation-composer " + styles.composer} onSubmit={(e) => { e.preventDefault(); send(); }}>{preferences && <a className="preferences-button" href="/profile#noah-preferences">Review Noah’s saved preferences</a>}{preferences && <label className="budget-field">Budget (optional, ZAR)<input type="number" min="1" max="100000" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 350" /></label>}<label htmlFor="noah-input" className="sr-only">Message Noah</label><textarea ref={inputRef} id="noah-input" placeholder={inConversation ? "Ask a follow-up…" : suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} rows={2} value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} /><div className="composer-actions"><button className="preferences-button" type="button" onClick={() => setPreferences(!preferences)} aria-expanded={preferences}><SlidersHorizontal size={16} /> Preferences{budget ? ` · R${budget}` : ""}</button><NoahSendControl loading={noah.loading} disabled={!input.trim()} onStop={noah.stop} /></div></form><p className="conversation-disclaimer">Review your basket and confirm before any order is created. Payment opens separately.</p>
    </section></main></AppShell>;
}

