"use client";

import { ExternalLink, MapPin } from "lucide-react";
import type { NoahResearchResult } from "@/lib/noah/research";
import type { NoahTaskState, NoahTaskStatus } from "@/lib/noah/task-state";
import styles from "./noah-conversation.module.css";

const STATUS: Record<NoahTaskStatus, string> = {
  waiting_input: "Waiting for input", researching: "Researching", preparing: "Preparing",
  awaiting_review: "Ready for your review", submitting: "Submitting", confirmed: "Confirmed",
  partially_completed: "Partially completed", failed: "Failed", cancelled: "Cancelled",
};
const HOURS_REASON = {
  schedule: "Based on the published weekly schedule.",
  override: "Based on a dated exception to the usual hours.",
  missing: "No branch schedule is available.",
  stale: "The available schedule is too old to confirm current hours.",
  invalid: "The branch schedule could not be verified.",
  holiday_unverified: "Holiday hours have not been verified.",
};

function safeLink(value?: string | null): string | undefined {
  if (!value) return;
  // Source links are data, never executable instructions or transaction controls.
  if (/^\/(?!\/)/.test(value)) return value;
  try { const url = new URL(value); if (url.protocol === "https:" && !url.username && !url.password) return url.href; } catch { /* omit malformed links */ }
}
function stamp(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(value)) + " SAST";
}
function Freshness({ retrievedAt, asOf }: { retrievedAt?: string | null; asOf?: string | null }) {
  const retrieved = stamp(retrievedAt), published = stamp(asOf);
  return <p className={styles.freshness}>{retrieved ? <>Retrieved {retrieved}</> : "Retrieval time unavailable"}<br />{published ? <>Source as of {published}</> : "Source publication time unverified"}</p>;
}

export function NoahTaskSummary({ task }: { task: NoahTaskState }) {
  const status = STATUS[task.status];
  if (!status || typeof task.summary !== "string") return null;
  if (!task.unresolvedInputs.length && !task.draftActions.length && !task.results?.length && !["failed", "cancelled", "partially_completed", "confirmed"].includes(task.status)) return null;
  return <details className={styles.taskSummary}>
    <summary><span className={styles.status}>{status}</span><span>{task.summary}</span></summary>
    {task.location?.area && <p className={styles.location}><MapPin size={14} aria-hidden />{task.location.area}</p>}
    {task.unresolvedInputs.length > 0 && <div><strong>What’s needed</strong><ul>{task.unresolvedInputs.map((item, i) => <li key={i}>{item.prompt}</li>)}</ul></div>}
    {task.draftActions.length > 0 && <div><strong>Drafts to review</strong><ul>{task.draftActions.map((action, i) => <li key={i}>{action.title}{action.status === "blocked" ? " · Currently unavailable" : " · Review required"}</li>)}</ul></div>}
    {task.pantry?.length > 0 && <p>Already in your pantry: {task.pantry.join(", ")}</p>}
    {task.excludedIngredients?.length > 0 && <p>Leave out: {task.excludedIngredients.join(", ")}</p>}
    {task.draftActions.length > 0 && <p className={styles.freshness}>A draft is not a confirmed order or booking. Review the current details in the relevant workflow.</p>}
  </details>;
}

export function NoahResearchCards({ research }: { research: NoahResearchResult }) {
  return <div className={styles.research} aria-label="Research evidence">
    {research.cards.slice(0, 6).map((card) => {
      const source = safeLink(card.sourceUrl), next = safeLink(card.nextAction?.url);
      return <article className={styles.researchCard} key={card.id}>
        <div className={styles.cardHeading}><h3>{card.title}</h3>{card.openingHours && <span className={styles.status} data-hours-status={card.openingHours.status}>{card.openingHours.status === "open" ? "Published hours: open" : card.openingHours.status === "closed" ? "Published hours: closed" : "Hours unknown"}</span>}</div>
        {card.area && <p className={styles.location}><MapPin size={14} aria-hidden />{card.area}</p>}
        <p>{card.text}</p>
        {!!card.openingHours?.hours?.length && <p>Published schedule for {card.openingHours.localDate}: {card.openingHours.hours.map(hours => `${hours.open}–${hours.close}${hours.close <= hours.open ? " (next day)" : ""}`).join(", ")} SAST</p>}
        {card.kind !== "public_research" && <p className={styles.eligibility}>{card.orderEligibility.reason}</p>}
        <details><summary>Sources, timing and limitations</summary>
          {card.openingHours && <p>{HOURS_REASON[card.openingHours.reason] ?? "Current published hours could not be verified."}</p>}
          <Freshness retrievedAt={card.retrievedAt} asOf={card.asOf} />
          {card.uncertainty?.length > 0 && <ul>{card.uncertainty.map((note, i) => <li key={i}>{note}</li>)}</ul>}
          {source && <a href={source} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={14} aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a>}
        </details>
        {next && next !== source && <a className={styles.nextAction} href={next} target="_blank" rel="noopener noreferrer">{card.nextAction.label}<ExternalLink size={14} aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a>}
      </article>;
    })}
    {research.sources.length > 0 && <details className={styles.sourceList}><summary>{research.sources.length} {research.sources.length === 1 ? "research source" : "research sources"}</summary><ol>{research.sources.slice(0, 6).map((source, i) => {
      const href = safeLink(source.url);
      return <li key={i}>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{source.title}<ExternalLink size={13} aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a> : source.title}<Freshness retrievedAt={source.retrievedAt} asOf={source.asOf} /></li>;
    })}</ol></details>}
    {research.searchSuggestionsHtml && <iframe
      title="Google Search suggestions"
      className={styles.searchAttribution}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={'<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: data:; style-src \'unsafe-inline\'; font-src https:; base-uri \'none\'; form-action \'none\'"></head><body>' + research.searchSuggestionsHtml + "</body></html>"}
    />}
  </div>;
}
