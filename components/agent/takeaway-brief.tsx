"use client";

import { useId, useState } from "react";
import { ChevronDown, ClipboardList, Users } from "lucide-react";
import type { MealPlan } from "@/lib/meal-plans";
import { formatZar } from "@/lib/utils";
import { ReferencePhoto } from "./reference-photo";
import styles from "./noah-conversation.module.css";

type Brief = NonNullable<MealPlan["takeaway"]>;

function PeopleEditor({ people, disabled, onRevise }: { people: number | null; disabled: boolean; onRevise: (text: string) => void }) {
  const id = useId();
  const [count, setCount] = useState(people === null ? "" : String(people));
  const value = Number(count);
  const valid = Number.isSafeInteger(value) && value >= 1 && value <= 12;

  return <form className={styles.briefEditor} aria-label="Update takeaway headcount" onSubmit={event => {
    event.preventDefault();
    if (!disabled && valid && value !== people) onRevise(`Update this takeaway brief for ${value} people`);
  }}>
    <label htmlFor={id}><Users size={15} aria-hidden /> People</label>
    <div>
      <input id={id} className="input-field" type="number" min={1} max={12} step={1} required value={count} disabled={disabled} onChange={event => setCount(event.target.value)} />
      <button type="submit" className="action-secondary" disabled={disabled || !valid || value === people}>Update brief</button>
    </div>
  </form>;
}

export function TakeawayBrief({ brief, revision, busy, onRevise, referenceScope }: { brief: Brief; revision: number; busy: boolean; onRevise: (text: string) => void; referenceScope?:string }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const budget = brief.budgetCents === undefined ? null : formatZar(brief.budgetCents / 100);
  const people = brief.people === null ? "Headcount needed" : `${brief.people} ${brief.people === 1 ? "person" : "people"}`;

  return <aside className={styles.takeawayBrief} aria-label="Shopping brief">
    <button className={styles.briefToggle} type="button" aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(value => !value)}>
      <ClipboardList size={19} aria-hidden />
      <span><strong>Shopping brief</strong><small>{people}{budget ? ` · ${budget}` : ""}</small></span>
      <ChevronDown size={18} aria-hidden className={styles.briefChevron} />
    </button>
    <div className={styles.briefContent} data-expanded={expanded} id={id} aria-busy={busy}>
      <p className="eyebrow">SHOPPING BRIEF</p>
      <h2>FreshStop takeaway</h2>
      <p className={styles.briefLocation}>Umkomaas</p>
      <dl className={styles.briefFacts}>
        <div><dt>{brief.deliveredBudget ? "Delivered budget" : "Goods budget"}</dt><dd>{budget ?? "Not set"}</dd></div>
        <div><dt>Cold drinks</dt><dd>{brief.drinks ? "Optional" : "Left out"}</dd></div>
        <div><dt>Burgers</dt><dd>{brief.burgers ? "Optional" : "Left out"}</dd></div>
      </dl>
      <PeopleEditor key={revision} people={brief.people} disabled={busy} onRevise={onRevise} />
      {referenceScope && <ReferencePhoto key={referenceScope} busy={busy} />}
      {busy && <p className={styles.briefFinePrint} role="status">Updating the brief…</p>}
      <p className={styles.briefFinePrint}>Review the matches separately. The final quote includes any delivery fee.</p>
    </div>
  </aside>;
}
