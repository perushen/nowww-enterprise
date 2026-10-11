"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Loader2, MapPin, Phone, RotateCcw, Share2, ShieldAlert, ShoppingBag } from "lucide-react";
import { CommerceBasket } from "@/components/agent/commerce-basket";
import { ControlRoomEntry } from "@/components/control-room/control-room-entry";
import { MealPlanView } from "@/components/agent/meal-plan";
import { LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import { actionHref } from "@/lib/noah-links";
import type { SafetyResponse } from "@/lib/safety";
import type { NoahMessage } from "@/components/agent/use-noah";

/**
 * The conversation itself, rendered the same way wherever Noah appears.
 */

export { actionHref };

/**
 * Help, when someone asks for it.
 *
 * Large targets and plain words, because whoever is reading this may be
 * frightened and using one hand. Calls go to the real services through the
 * phone's own dialler. Nothing here says help is coming, because NOWWW cannot
 * send it; the notice says that in so many words.
 */
function SafetyPanel({ safety }: { safety: SafetyResponse }) {
  const [shareNote, setShareNote] = useState("");
  const [sharing, setSharing] = useState(false);

  async function shareLocation() {
    setSharing(true);
    setShareNote("Finding where you are…");
    try {
      const found = await locateDevice();
      const link = "https://maps.google.com/?q=" + found.lat.toFixed(6) + "," + found.lng.toFixed(6);
      const text = "I need help. This is where I am: " + found.address;
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: "My location", text, url: link });
        setShareNote("Your location is ready to send.");
      } else if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text + " " + link);
        setShareNote("Your location is copied. Paste it into a message to someone you trust.");
      } else {
        setShareNote("Send this link to someone you trust: " + link);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setShareNote("");
      else setShareNote(e instanceof LocateError ? e.message : locateMessage("unavailable"));
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className={"safety-panel " + (safety.level === "emergency" ? "is-emergency" : "")} role="alert">
      <div className="safety-heading">
        <ShieldAlert size={20} aria-hidden />
        <strong>{safety.level === "emergency" ? "Get help now" : "Stay safe"}</strong>
      </div>
      <div className="safety-actions">
        {safety.actions.map((action) =>
          action.kind === "call" ? (
            <a key={action.number} className="safety-action" href={"tel:" + action.number}>
              <Phone size={20} aria-hidden />
              <span>
                <b>{action.label}</b>
                <small>{action.number} · {action.detail}</small>
              </span>
            </a>
          ) : (
            <button key="share" type="button" className="safety-action" onClick={() => void shareLocation()} disabled={sharing}>
              {sharing ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Share2 size={20} aria-hidden />}
              <span>
                <b>{action.label}</b>
                <small>{action.detail}</small>
              </span>
            </button>
          ),
        )}
      </div>
      {/* After the official numbers, never before them (directive §16, "Noah and Control Room"). */}
      <div className="safety-actions mt-2"><ControlRoomEntry compact /></div>
      {shareNote && <p role="status" className="safety-note"><MapPin size={14} aria-hidden /> {shareNote}</p>}
      <p className="safety-disclaimer">{safety.notice}</p>
    </div>
  );
}

export function NoahThread({
  messages,
  loading,
  thinking,
  error,
  onRetry,
}: {
  messages: NoahMessage[];
  loading: boolean;
  thinking: string;
  error: string;
  onRetry: () => void;
}) {
  return (
    <>
      {messages.map((message, index) => (
        <div className={"message message-" + message.role} key={index}>
          <span className="message-label">{message.role === "user" ? "YOU" : "NOAH"}</span>
          {/* Knowledge first, then what NOWWW has for it: a recipe, then its ingredients. */}
          {/* A meal plan shows its own method, step by step, so the same text is not shown twice. */}
          {message.knowledge && !message.plan?.recipes?.length && (
            <div className="noah-knowledge">
              <p className="noah-knowledge-note">{message.knowledgeNote || "From Noah’s general knowledge — not a NOWWW listing."}</p>
              <p className="whitespace-pre-wrap">{message.knowledge}</p>
            </div>
          )}
          <p>{message.content}</p>
          {message.plan && <MealPlanView plan={message.plan} />}
          {message.safety && <SafetyPanel safety={message.safety} />}
          {!!message.actions?.length && (
            <div className="proposal-list">
              <div className="proposal-heading"><Check size={15} /> Suggestions to review</div>
              {message.actions.map((action, i) => (
                <Link className="proposal-item" key={i} href={actionHref(action)}>
                  <span className="idea-icon"><ShoppingBag size={19} /></span>
                  <div>
                    <h3>{action.title}</h3>
                    {action.notes && <p>{action.notes}</p>}
                    {action.destinationQuery && <p className="proposal-place"><MapPin size={12} aria-hidden /> {action.destinationQuery}</p>}
                  </div>
                  <ArrowUpRight size={20} aria-hidden />
                </Link>
              ))}
            </div>
          )}
        </div>
      ))}
      <CommerceBasket products={messages.flatMap((m) => m.products || [])} constraints={messages.filter(m => m.role === "agent").at(-1)?.constraints} />
      {loading && (
        <div className="noah-thinking" role="status" aria-live="polite">
          <span className="noah-thinking-dot" aria-hidden />
          <span key={thinking} className="noah-thinking-text">{thinking}…</span>
        </div>
      )}
      {error && (
        <div className="message-error" role="alert">
          <p>{error}</p>
          <button onClick={onRetry} disabled={loading}><RotateCcw size={15} /> Try again</button>
          <Link href="/explore">Browse instead</Link>
        </div>
      )}
    </>
  );
}
