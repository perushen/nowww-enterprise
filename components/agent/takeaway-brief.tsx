"use client";

import { useId, useState } from "react";
import { ChevronDown, ClipboardList, Users } from "lucide-react";
import type { MealPlan } from "@/lib/meal-plans";
import { formatZar } from "@/lib/utils";
import { takeawayBudgetRevision } from "@/lib/noah/takeaway-brief-state";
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

function BudgetEditor({ cents, inclusive, delivered, disabled, onRevise }: { cents?:number; inclusive:boolean; delivered:boolean; disabled:boolean; onRevise:(text:string)=>void }) {
  const id=useId();
  const [value,setValue]=useState(cents===undefined?"":(cents/100).toFixed(2));
  const [allowEqual,setAllowEqual]=useState(inclusive);
  const update=takeawayBudgetRevision(value,allowEqual,delivered);
  const unchanged=update?.cents===cents&&allowEqual===inclusive;
  return <details className={styles.budgetEditor}><summary>Edit budget</summary>
    <form className={styles.briefEditor} aria-label="Update takeaway budget" onSubmit={event=>{
      event.preventDefault(); if(!disabled&&update&&!unchanged) onRevise(update.text);
    }}>
      <label htmlFor={id}>{delivered?"Delivered budget (R)":"Goods budget (R)"}</label>
      <input id={id} className="input-field" inputMode="decimal" required maxLength={12} value={value} disabled={disabled} aria-invalid={!!value&&!update} aria-describedby={id+"-hint"} onChange={event=>setValue(event.target.value)}/>
      <label htmlFor={id+"-limit"}>Budget limit</label>
      <select id={id+"-limit"} className="input-field" value={allowEqual?"at-most":"under"} disabled={disabled} onChange={event=>setAllowEqual(event.target.value==="at-most")}>
        <option value="at-most">At most (equal total allowed)</option><option value="under">Under (total must be lower)</option>
      </select>
      <p id={id+"-hint"} className={styles.briefFinePrint}>{value&&!update?"Enter an amount in rand, for example 180 or 180.50.":delivered?"The final delivery quote must fit this limit.":"Delivery is quoted separately."}</p>
      <button type="submit" className="action-secondary" disabled={disabled||!update||unchanged}>Update budget</button>
    </form></details>;
}

export function TakeawayBrief({ brief, revision, busy, onRevise, referenceScope, budgetInclusive=true }: { brief: Brief; revision: number; busy: boolean; onRevise: (text: string) => void; referenceScope?:string; budgetInclusive?:boolean }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const budget = brief.budgetCents === undefined ? null : `${budgetInclusive?"At most":"Under"} ${formatZar(brief.budgetCents / 100)}`;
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
      <BudgetEditor key={"budget-"+revision} cents={brief.budgetCents} inclusive={budgetInclusive} delivered={brief.deliveredBudget} disabled={busy} onRevise={onRevise} />
      {referenceScope && <ReferencePhoto key={referenceScope} busy={busy} />}
      {busy && <p className={styles.briefFinePrint} role="status">Updating the brief…</p>}
      <p className={styles.briefFinePrint}>Review the matches separately. The final quote includes any delivery fee.</p>
    </div>
  </aside>;
}
