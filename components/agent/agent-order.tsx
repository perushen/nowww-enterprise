"use client";
import { useEffect, useRef, useState } from "react";
import { CommerceBasket } from "@/components/agent/commerce-basket";
import type { CommerceProduct } from "@/lib/agent-commerce";
import { NoahMark } from "@/components/site/noah-mark";
import { useRotatingSuggestion } from "@/components/agent/use-rotating-suggestion";
import Link from "next/link";
import { parseRideIntent, rideIntentHref } from "@/lib/ride/intent";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, ArrowRight, Plus, Loader2, RotateCcw, ShoppingBag, Check, SlidersHorizontal } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
type Action = { type: string; title: string; notes?: string; estimatedTotal?: number; pickupQuery?: string; destinationQuery?: string };

/**
 * Where a suggestion leads.
 *
 * The place Noah resolved is carried into the form, so a customer who said "to
 * the airport tomorrow at 6am" arrives with King Shaka in the destination field
 * rather than their own sentence sitting in an address box.
 */
function actionHref(action: Action) {
  const base = action.type === "RIDE" ? "/ride" : action.type === "DELIVERY" ? "/delivery" : "/feed";
  if (base === "/feed") return base;
  const params = new URLSearchParams();
  if (action.pickupQuery) params.set("pickup", action.pickupQuery);
  if (action.destinationQuery) params.set("destination", action.destinationQuery);
  const query = params.toString();
  return query ? base + "?" + query : base;
}
type Message = { role: "user" | "agent"; content: string; actions?: Action[]; products?: CommerceProduct[] };
export function AgentOrder() {
  const search = useSearchParams();
  const router = useRouter();
  const [input, setInput] = useState(search.get("prompt") || "");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [budget, setBudget] = useState("");
  const [preferences, setPreferences] = useState(false);
  const [lastAttempt, setLastAttempt] = useState("");
  const [composerFocused, setComposerFocused] = useState(false);
  const suggestion = useRotatingSuggestion(composerFocused || input.length > 0 || loading);
  const city = useSession((s) => s.city);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (messages.length) end.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); }, [messages, loading]);
  async function send(text = input, retry = false) {
    if (!text.trim() || loading) return;
    const value = text.trim();
    const ride = parseRideIntent(value);
    if(ride){router.push(rideIntentHref(ride));return;}
    setLastAttempt(value); setError(""); setLoading(true); setInput("");
    if (!retry) setMessages((items) => [...items, { role: "user", content: value }]);
    try {
      const res = await fetch("/api/agent/order", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(45000), body: JSON.stringify({ message: budget ? `${value}\nMy budget is R${budget}.` : value, location: city ? { city } : undefined, history: messages.map((m) => ({ role: m.role, content: m.content })) }) });
      const data = await res.json();
      if (!res.ok) throw new Error("Noah is unavailable right now. Please try again or explore the marketplace.");
      const actions = Array.isArray(data.actions) ? data.actions.filter((a: Action) => a && typeof a.title === "string" && a.type !== "CANNABIS") : [];
      setMessages((items) => [...items, { role: "agent", content: data.reply || "Tell me a little more about what you need.", actions, products: Array.isArray(data.products) ? data.products : [] }]);
    } catch { setError("Noah is unavailable right now. Your request has not been booked. You can retry or browse directly."); }
    finally { setLoading(false); }
  }
  return <AppShell><main id="main-content" className="agent-workspace container-app"><aside className="agent-sidebar"><span className="eyebrow">YOUR PERSONAL ASSISTANT</span><h1>Room for<br />possibility.</h1><p>A little clarity for whatever comes next.</p><button className="action-secondary" onClick={() => { setMessages([]); setInput(""); setError(""); }} disabled={loading}><Plus size={17} /> New conversation</button><div className="agent-side-note"><span className="noah-symbol"><NoahMark size={24} /></span><h2>Plan with Noah.<br />Decide for yourself.</h2><p>Find listed products, build your basket, and review the total before checkout.</p><Link href="/feed" className="text-link">Explore on your own <ArrowRight size={16} /></Link></div></aside>
    <section className="conversation-panel" aria-label="Noah conversation"><header className="conversation-header"><div className="agent-identity"><span className="noah-symbol small"><NoahMark size={20} /></span><div><strong>Noah</strong><span>Let&apos;s think it through.</span></div></div><span className="quiet-badge">SHOP WITH NOAH</span><button className="conversation-new" aria-label="New conversation" title="New conversation" disabled={loading} onClick={() => { setMessages([]); setInput(""); setError(""); }}><Plus size={19} /></button></header>
      <div className="conversation-scroll" role="log" aria-live="polite" aria-label="Conversation messages">{!messages.length && <div className="conversation-welcome"><span className="noah-orb"><NoahMark size={35} strokeWidth={1.2} /></span><h2>Big plans.<br />Small everyday things.</h2><p>Tell me what you need. We&apos;ll work out a plan, together.</p><div className="conversation-starters">{["Plan dinner for two", "Help me plan a ride", "Send a parcel"].map((text) => <button key={text} onClick={() => setInput(text)}>{text}<ArrowUpRight size={15} /></button>)}</div></div>}
      {messages.map((message, index) => <div className={`message message-${message.role}`} key={index}><span className="message-label">{message.role === "user" ? "YOU" : "NOAH"}</span><p>{message.content}</p>{!!message.actions?.length && <div className="proposal-list"><div className="proposal-heading"><Check size={15} /> Suggestions to review</div>{message.actions.map((action, i) => <div className="proposal-item" key={i}><span className="idea-icon"><ShoppingBag size={19} /></span><div><h3>{action.title}</h3>{action.notes && <p>{action.notes}</p>}<small>Price and availability to be confirmed</small></div><Link aria-label={`Explore options for ${action.title}`} href={actionHref(action)}><ArrowUpRight size={20} /></Link></div>)}</div>}</div>)}
      <CommerceBasket products={messages.flatMap(m => m.products || [])} />{loading && <div className="agent-loading" role="status"><Loader2 className="animate-spin" size={18} /> Preparing suggestions…</div>}<div ref={end} /></div>
      {error && <div className="message-error" role="alert"><p>{error}</p><button onClick={() => void send(lastAttempt, true)} disabled={loading}><RotateCcw size={15} /> Retry</button><Link href="/feed">Explore marketplace</Link></div>}
      <form className="conversation-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>{preferences && <label className="budget-field">Budget (optional, ZAR)<input type="number" min="1" max="100000" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 350" /></label>}<label htmlFor="noah-input" className="sr-only">Message Noah</label><textarea id="noah-input" placeholder={suggestion} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} rows={2} value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }} /><div className="composer-actions"><button className="preferences-button" type="button" onClick={() => setPreferences(!preferences)} aria-expanded={preferences}><SlidersHorizontal size={16} /> Preferences{budget ? ` · R${budget}` : ""}</button><button className="send-button" disabled={loading || !input.trim()} aria-label="Send message">{loading ? <Loader2 size={21} className="animate-spin" /> : <ArrowUpRight size={23} />}</button></div></form><p className="conversation-disclaimer">Review your basket and confirm before any order is created. Payment opens separately.</p>
    </section></main></AppShell>;
}
