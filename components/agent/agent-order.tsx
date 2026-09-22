"use client";
import { useEffect, useRef, useState } from "react";
import { NoahMark } from "@/components/site/noah-mark";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import { useNoah } from "@/components/agent/use-noah";
import { NoahThread } from "@/components/agent/noah-thread";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, ArrowRight, Plus, Loader2, SlidersHorizontal } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
import { useMoment } from "@/lib/use-moment";

export { actionHref } from "@/components/agent/noah-thread";

/**
 * Noah with the whole screen.
 *
 * The same engine as the home page. Rides are no longer diverted to /ride by a
 * pattern match before Noah sees them — that is what put "the airport tomorrow
 * at 6am" into a destination box. Noah reads the request and offers the ride
 * with the place it resolved.
 */
export function AgentOrder() {
  const search = useSearchParams();
  const city = useSession((s) => s.city);
  const noah = useNoah({ city: city || undefined });
  const [input, setInput] = useState(search.get("prompt") || "");
  const [budget, setBudget] = useState("");
  const [preferences, setPreferences] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const suggestion = useRotatingSuggestion(composerFocused || input.length > 0 || noah.loading);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!noah.messages.length && !noah.loading) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "instant" : "smooth" });
  }, [noah.messages, noah.loading]);

  function send(text = input) {
    if (!text.trim() || noah.loading) return;
    setInput("");
    void noah.send(text, { budget: budget || undefined });
  }

  /**
   * The greeting the home page already gives. Noah's own welcome was fixed
   * text and three fixed starters, so the one surface named after paying
   * attention was the one that did not: "Send a parcel" at eleven at night,
   * and no acknowledgement of the time from the assistant itself.
   *
   * Null before hydration and on the server, which is why the fixed copy is
   * still here as the fallback rather than deleted.
   */
  const moment = useMoment();

  return <AppShell fitViewport><main id="main-content" className="agent-workspace container-app"><aside className="agent-sidebar"><span className="eyebrow">YOUR PERSONAL ASSISTANT</span><h1>Room for<br />possibility.</h1><p>A little clarity for whatever comes next.</p><button className="action-secondary" onClick={noah.reset} disabled={noah.loading}><Plus size={17} /> New conversation</button><div className="agent-side-note"><span className="noah-symbol"><NoahMark size={24} /></span><h2>Plan with Noah.<br />Decide for yourself.</h2><p>Find listed products, plan a ride or parcel, and review the total before anything is ordered.</p><Link href="/explore" className="text-link">Explore on your own <ArrowRight size={16} /></Link></div></aside>
    <section className="conversation-panel" aria-label="Noah conversation"><header className="conversation-header"><div className="agent-identity"><span className="noah-symbol small"><NoahMark size={20} /></span><div><strong>Noah</strong><span>Let&apos;s think it through.</span></div></div><span className="quiet-badge">SHOP WITH NOAH</span><button className="conversation-new" aria-label="New conversation" title="New conversation" disabled={noah.loading} onClick={noah.reset}><Plus size={19} /></button></header>
      <div className={"conversation-scroll" + (!noah.messages.length && !noah.loading && !noah.error ? " is-welcome" : "")} tabIndex={0} role="log" aria-live="polite" aria-label="Conversation messages">
        {!noah.messages.length && !noah.loading && <div className="conversation-welcome"><span className="noah-orb"><NoahMark size={35} strokeWidth={1.2} /></span><h2>{moment ? moment.greeting : <>Big plans.<br />Small everyday things.</>}</h2><p>{moment?.occasion ? `${moment.occasion.name} ${moment.occasion.daysAway === 0 ? "is today" : "is coming up"}. Tell me what you need and we'll work out a plan, together.` : "Tell me what you need. We'll work out a plan, together."}</p><div className="conversation-starters">{(moment ? moment.intents.slice(0, 3) : ["Plan dinner for two", "Get me to the airport", "Send a parcel"]).map((text) => <button key={text} onClick={() => setInput(text)}>{text}<ArrowUpRight size={15} /></button>)}</div></div>}
        <NoahThread messages={noah.messages} loading={noah.loading} thinking={noah.thinking} error={noah.error} onRetry={noah.retry} />
        <div ref={end} />
      </div>
      <form className="conversation-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>{preferences && <label className="budget-field">Budget (optional, ZAR)<input type="number" min="1" max="100000" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 350" /></label>}<label htmlFor="noah-input" className="sr-only">Message Noah</label><textarea id="noah-input" placeholder={suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} rows={2} value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} /><div className="composer-actions"><button className="preferences-button" type="button" onClick={() => setPreferences(!preferences)} aria-expanded={preferences}><SlidersHorizontal size={16} /> Preferences{budget ? ` · R${budget}` : ""}</button><button className="send-button" disabled={noah.loading || !input.trim()} aria-label="Send message">{noah.loading ? <Loader2 size={21} className="animate-spin" /> : <ArrowUpRight size={23} />}</button></div></form><p className="conversation-disclaimer">Review your basket and confirm before any order is created. Payment opens separately.</p>
    </section></main></AppShell>;
}
