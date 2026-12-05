"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Check, ChefHat, ShoppingBasket } from "lucide-react";
import type { MealPlan } from "@/lib/meal-plans";
import { fitsNoahBudget } from "@/lib/noah-constraints";
import { nextCartAddition, useSession } from "@/lib/store";
import { PILOT_PROPOSAL_TAG, pilotProposalNote } from "@/lib/pilot-proposal";
import { formatZar } from "@/lib/utils";
import { TakeawayMatchDetails, takeawayExtraStatus } from "./takeaway-match-details";

type Brief = NonNullable<MealPlan["brief"]>;
type Store = MealPlan["stores"][number];
const cleanLabel = (s: string) => /^[\p{L}\p{N} &'’(),-]{1,80}$/u.test(s.trim());
const textRand = (cents?: number) => cents === undefined ? "" : (cents / 100).toFixed(2).replace(/\.00$/, "");

function BriefEditor({ brief, onRevise }: { brief: Brief; onRevise: (message: string) => void }) {
  const id = useId();
  const [people, setPeople] = useState(String(brief.people));
  const [budget, setBudget] = useState(textRand(brief.budgetCents));
  const [merchant, setMerchant] = useState(brief.merchant ?? "");
  const [occasion, setOccasion] = useState(brief.occasion ?? "");
  const [area, setArea] = useState(brief.area ?? "");
  const [side, setSide] = useState<string>(brief.side ?? "");
  const [substitutions, setSubstitutions] = useState(brief.substitutions ?? "");
  const [extraDiet, setExtraDiet] = useState("");
  const [error, setError] = useState("");
  const activeDiet = brief.requiredDiet?.join(", ") || "";

  function submit() {
    setError("");
    const count = Number(people);
    if (!Number.isSafeInteger(count) || count < 1 || count > 60) return setError("Enter a whole number from 1 to 60.");
    const amount = budget.replace(",", ".").trim();
    if (amount && (!/^\d{1,6}(?:\.\d{1,2})?$/.test(amount) || Number(amount) > 100000))
      return setError("Enter a goods budget between R0 and R100,000.");
    if ([occasion, area, merchant, extraDiet].some(s => s.trim() && !cleanLabel(s)))
      return setError("Use a short name or dietary note without sentence punctuation.");
    const clauses: string[] = [];
    if (count !== brief.people) clauses.push(`Update this meal plan for ${count} people`);
    if (amount && Math.round(Number(amount) * 100) !== brief.budgetCents) clauses.push(`My budget is R${amount}`);
    if (merchant.trim() && merchant.trim() !== brief.merchant) clauses.push(`From ${merchant.trim()}`);
    if (occasion.trim() && occasion.trim() !== brief.occasion) clauses.push(`Occasion: ${occasion.trim()}`);
    if (area.trim() && area.trim() !== brief.area) clauses.push(`In ${area.trim()}`);
    if (side !== brief.side && (side === "rice" || side === "bread")) clauses.push(`With ${side}`);
    if (substitutions && substitutions !== brief.substitutions)
      clauses.push(substitutions === "no" ? "No substitutions" : "Ask before substitutions");
    if (extraDiet.trim()) clauses.push(`Dietary needs: ${extraDiet.trim()}`);
    if (!clauses.length) return setError("Change a detail before asking Noah to recalculate.");
    onRevise(clauses.join(". ") + ".");
  }

  return <details className="meal-plan-recipe">
    <summary>Edit the shopping brief</summary>
    <form aria-label="Edit the shopping brief" className="grid gap-3 py-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); submit(); }}>
      <label htmlFor={id + "-people"}>People
        <input id={id + "-people"} className="input-field block w-full" type="number" min={1} max={60} step={1} value={people} onChange={e => setPeople(e.target.value)} required />
      </label>
      <label htmlFor={id + "-budget"}>Goods budget cap (R)
        <input id={id + "-budget"} className="input-field block w-full" inputMode="decimal" maxLength={9} value={budget} onChange={e => setBudget(e.target.value)} />
      </label>
      <label htmlFor={id + "-occasion"}>Occasion
        <input id={id + "-occasion"} className="input-field block w-full" maxLength={80} value={occasion} onChange={e => setOccasion(e.target.value)} />
      </label>
      <label htmlFor={id + "-area"}>Area
        <input id={id + "-area"} className="input-field block w-full" maxLength={80} value={area} onChange={e => setArea(e.target.value)} />
      </label>
      <label htmlFor={id + "-store"}>Preferred store
        <input id={id + "-store"} className="input-field block w-full" maxLength={80} value={merchant} onChange={e => setMerchant(e.target.value)} />
      </label>
      <label htmlFor={id + "-side"}>Side
        <select id={id + "-side"} className="input-field block w-full" value={side} onChange={e => setSide(e.target.value)}>
          {side !== "rice" && side !== "bread" && <option value={side}>{side || "Keep current side"}</option>}
          <option value="rice">Rice</option><option value="bread">Bread</option>
        </select>
      </label>
      <label htmlFor={id + "-diet"}>Additional dietary needs
        <input id={id + "-diet"} className="input-field block w-full" maxLength={80} value={extraDiet} onChange={e => setExtraDiet(e.target.value)} placeholder="e.g. halal, no peanuts" />
        {activeDiet && <small className="meal-plan-sub">Currently: {activeDiet}</small>}
      </label>
      <label htmlFor={id + "-subs"}>Substitutions
        <select id={id + "-subs"} className="input-field block w-full" value={substitutions} onChange={e => setSubstitutions(e.target.value as "" | "ask" | "no")}>
          {!brief.substitutions && <option value="">Keep current preference</option>}
          <option value="ask">Ask me first</option><option value="no">No substitutions</option>
        </select>
      </label>
      <p className="meal-plan-sub sm:col-span-2">Blank details stay unchanged. Noah recalculates the quantities and stock matches before anything goes in your basket.</p>
      {error && <p role="alert" className="text-danger sm:col-span-2">{error}</p>}
      <button type="submit" className="action-secondary sm:col-span-2">Recalculate my plan</button>
    </form>
  </details>;
}

function orderable(store: Store, item: Store["items"][number]) {
  return store.proposalOnly === false && item.indicative === false && item.sized === true &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 20 &&
    Number.isSafeInteger(item.unitCents) && item.unitCents >= 50;
}

export function MealPlanView({ plan, active = true, onRevise, separateTakeawayBrief = false }: {
  plan: MealPlan; active?: boolean; onRevise?: (message: string) => void; separateTakeawayBrief?: boolean;
}) {
  const [added, setAdded] = useState<Record<string, string>>({});
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [familyPeople, setFamilyPeople] = useState(String(plan.takeaway?.people ?? ""));
  const cart = useSession((s) => s.cart);
  const required = plan.missing.filter(m => !m.optional);
  const optional = plan.missing.filter(m => m.optional);
  const recipes = plan.recipes ?? [];
  const brief = plan.brief;
  const takeaway = plan.takeaway;
  const extras = takeaway ? [...takeaway.drinkChoices,...takeaway.burgerChoices] : [];
  const chosenExtras = extras.filter(p=>extraIds.includes(p.id));
  const strict = /\bchristmas\b/i.test(brief?.occasion ?? "");
  const needsReplacement = (store: Store, saved: typeof cart) => saved.some(line => line.vendorId !== store.vendorId) ||
    ((strict || !!takeaway) && saved.some(line => store.items.some(item => orderable(store, item) && item.productId === line.id) || chosenExtras.some(extra=>extra.id===line.id)));
  const completeStore = (store: Store) => !required.length && plan.stores.length === 1 && store.items.every(item => orderable(store, item));

  function put(store: Store, replace: boolean) {
    if (!active || plan.constraintIssue || store.proposalOnly) return;
    const fail = (message: string) => setAdded(a => ({ ...a, [store.vendorId]: `error:${message}` }));
    const selected = store.items.filter(item => orderable(store, item));
    if (!selected.length) return fail("No reviewed, priced packs are available for your basket.");
    if (!completeStore(store) && !window.confirm("This is only part of the shopping list. Missing or unverified items will not be added. Add these reviewed packs?")) return;
    const saved = useSession.getState().cart;
    const replacing = needsReplacement(store, saved);
    if (replacing && !replace) return fail("Review or replace the existing basket before adding these packs.");
    if (replacing && !window.confirm("Replace your existing basket with these reviewed packs?")) return;
    let next = replacing ? [] : saved;
    const reviewed = [...selected, ...chosenExtras.map(extra=>({productId:extra.id,name:extra.name,unitCents:extra.unitCents,quantity:1,category:"Grocery"}))];
    for (const item of reviewed) {
      const res = nextCartAddition(next, {
        id: item.productId, name: item.name, price: item.unitCents / 100, qty: item.quantity,
        vendor: store.merchant, vendorId: store.vendorId, category: item.category,
      });
      if (!res.ok) return fail(res.message);
      next = res.cart;
    }
    const cap = plan.constraints?.budget ?? (brief?.budgetCents !== undefined
      ? { maximumCents: brief.budgetCents, inclusive: true, currency: "ZAR" as const } : undefined);
    const total = next.reduce((sum, line) => sum + Math.round(line.price * 100) * line.qty, 0);
    if (cap && !fitsNoahBudget(total, cap))
      return fail("The resulting basket exceeds your goods budget. Review your existing basket or recalculate the plan.");
    // Commit once after validating the entire batch; a failed item never leaves
    // a half-added basket or discards products from another store.
    const cartSpendLimit = cap ? { maximumCents:cap.maximumCents, inclusive:cap.inclusive, scope:takeaway?.deliveredBudget ? "delivered" as const : "goods" as const }
      : replacing || !saved.length ? null : useSession.getState().cartSpendLimit;
    useSession.setState({ cart: next, cartSpendLimit, cartNotice: "Reviewed packs added to your basket." });
    setAdded(a => ({ ...a, [store.vendorId]: "ok" }));
  }

  return (
    <section className="meal-plan" aria-label={plan.title}>
      <h3>{plan.title}</h3>
      {takeaway && <div className="meal-plan-recipe">
        {!separateTakeawayBrief && <p className="meal-plan-sub">FreshStop Umkomaas · {takeaway.people ? `For ${takeaway.people} people` : "How many people?"}
          {takeaway.budgetCents !== undefined ? ` · ${formatZar(takeaway.budgetCents / 100)} ${takeaway.deliveredBudget ? "delivered budget" : "budget"}` : ""}</p>}
        {!separateTakeawayBrief && active && onRevise && <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{
          e.preventDefault();
          const n=Number(familyPeople);
          if(Number.isSafeInteger(n)&&n>=1&&n<=12&&n!==takeaway.people)onRevise(`Update this takeaway brief for ${n} people`);
        }}>
          <label className="text-sm">People<input className="input-field block" type="number" min={1} max={12} step={1} required value={familyPeople} onChange={e=>setFamilyPeople(e.target.value)} /></label>
          <button className="action-secondary" type="submit" disabled={Number(familyPeople)===takeaway.people}>Update brief</button>
        </form>}
        <p className="meal-plan-sub"><b>Optional extras</b> · none added until you select them</p>
        {(["drinks","burgers"] as const).map(key=>{
          const choices=key==="drinks"?takeaway.drinkChoices:takeaway.burgerChoices;
          return <div key={key} className="mb-2">
            <p className="meal-plan-sub">{key==="drinks"?"Cold drinks":"Burgers"}: {takeawayExtraStatus(takeaway.review?.[key],takeaway[key],choices.length)}</p>
            {takeaway[key] && choices.map(choice=><label key={choice.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={extraIds.includes(choice.id)} disabled={!active || !!plan.constraintIssue || !plan.stores.length}
                onChange={e=>{setAdded({});setExtraIds(ids=>e.target.checked?[...new Set([...ids,choice.id])]:ids.filter(id=>id!==choice.id));}} />
              {choice.name} · {formatZar(choice.unitCents / 100)}
            </label>)}
            {active && onRevise && <button type="button" className="action-secondary" onClick={()=>onRevise(takeaway[key]?`Skip ${key}`:`Show ${key}`)}>
              {takeaway[key]?`Leave out ${key}`:`Show ${key}`}
            </button>}
          </div>;
        })}
      </div>}
      {(plan.kind !== "list" || !!brief?.occasion) && <p className="meal-plan-sub">
        {[brief?.occasion, `For ${plan.people} ${plan.people === 1 ? "person" : "people"}`, brief?.area,
          brief?.budgetCents === undefined ? "" : `${formatZar(brief.budgetCents / 100)} goods cap (delivery quoted later)`].filter(Boolean).join(" · ")}
      </p>}
      {!active && <p className="meal-plan-note">Earlier plan. Use Noah’s latest plan to change or add packs.</p>}
      {active && brief && onRevise && <BriefEditor brief={brief} onRevise={onRevise} />}
      {plan.constraintIssue && <p role="alert" className="meal-plan-note">{plan.constraintIssue}</p>}
      {recipes.map(recipe => <details key={recipe.id} className="meal-plan-recipe">
        <summary><ChefHat size={16} aria-hidden /> How to make {recipe.title.toLowerCase()}</summary>
        <p className="meal-plan-sub">Serves {recipe.serves} · prep about {recipe.prepMinutes} min · cooking about {recipe.cookMinutes} min. From Noah’s general knowledge, not a NOWWW listing.</p>
        <ol>{recipe.steps.map(step => <li key={step}>{step}</li>)}</ol>
      </details>)}
      {plan.notes.map(note => <p key={note} role="note" className="meal-plan-note">{note}</p>)}
      {required.length > 0 && <div className="meal-plan-missing">
        <b>{takeaway ? "Main meal not available to add" : "Required ingredients not covered"}</b>
        <ul>{required.map(m => <li key={m.item}>{m.item}: {m.need}
          {m.reason === "halaal_unverified" ? " (halal status unverified)" :
            m.reason === "dietary_unverified" ? " (dietary suitability unverified)" :
            m.reason === "quantity_unavailable" ? " (enough packs not confirmed)" : m.reason === "unverified_listing" ? " (store, price or stock not verified)" : " (no eligible match)"}</li>)}</ul>
      </div>}
      {plan.stores.map((store, index) => {
        const rows = store.items.filter(item => orderable(store, item));
        const subtotal = rows.reduce((sum, item) => sum + item.quantity * item.unitCents, 0) + chosenExtras.reduce((sum,item)=>sum+item.unitCents,0);
        const state = added[store.vendorId];
        const replace = needsReplacement(store, cart);
        const full = completeStore(store);
        return <div key={store.vendorId} className="meal-plan-store">
          <p className="meal-plan-store-head"><b>{plan.stores.length > 1 ? `Store ${index + 1} of ${plan.stores.length}: ` : ""}{store.merchant}</b>{store.proposalOnly && <span className="meal-plan-proposal">{PILOT_PROPOSAL_TAG}</span>}</p>
          <ul>{store.items.map(item => <li key={item.productId}>
            <div><b>{item.name}</b><small>{item.for} · needed {item.need}
              {item.packLabel ? ` · ${item.packLabel}` : ""}
              {item.coverage ? ` · ${item.coverage}` : ""}
              {item.halaalNamed ? " · product halal evidence checked" : ""}
              {!item.sized ? " · pack size unverified" : ""}
              {item.indicative !== false ? " · price unconfirmed" : ""}
            </small></div>
            <span className="meal-plan-price">{orderable(store, item) ? `${item.quantity} × · ${formatZar(item.quantity * item.unitCents / 100)}` : "Not orderable"}</span>
          </li>)}</ul>
          {rows.some(row=>row.productId===takeaway?.review?.mainProductId) && <TakeawayMatchDetails currentPlan={active} />}
          {rows.length > 0 && <p className="meal-plan-subtotal">Reviewed goods {formatZar(subtotal / 100)} <small>delivery quoted separately</small></p>}
          {store.proposalOnly ? <p className="meal-plan-note">{pilotProposalNote(store.merchant)}</p> :
            !active || !!plan.constraintIssue ? null :
            <div className="help-actions">
              {state === "ok" ? <div className="meal-plan-added">
                <Check size={16} aria-hidden /><span role="status">Packs in your basket.</span>
                <Link href="/order" className="text-link underline">Review basket</Link>
              </div> : <>
                {!full && rows.length > 0 && <p className="meal-plan-note">This is a partial basket. You’ll need to cover ingredients not included here.</p>}
                <button type="button" className={replace || !full ? "action-secondary" : "action-primary"} disabled={!rows.length} onClick={() => put(store, replace)}>
                  <ShoppingBasket size={18} aria-hidden /> {replace ? "Replace basket with reviewed packs" : full ? "Put reviewed packs in my basket" : "Add available packs only"}
                </button>
              </>}
            </div>}
          {state?.startsWith("error:") && <p role="alert" className="text-danger">{state.slice(6)}</p>}
        </div>;
      })}
      {optional.length > 0 && <p className="meal-plan-sub">Also useful, not matched: {optional.map(m => m.item.toLowerCase()).join(", ")}.</p>}
    </section>
  );
}
