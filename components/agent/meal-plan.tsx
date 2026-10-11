"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChefHat, ShoppingBasket } from "lucide-react";
import type { MealPlan } from "@/lib/meal-plans";
import { useSession } from "@/lib/store";
import { PILOT_PROPOSAL_TAG, pilotProposalNote } from "@/lib/pilot-proposal";
import { formatZar } from "@/lib/utils";

/**
 * Noah's meal plan, as a customer reviews it (directive §10: understand,
 * prepare, review, then approve).
 *
 * One section per store, because each is its own order and payment. Every
 * quantity can be changed before anything goes into the basket, nothing is
 * added until "Put these in my basket" is pressed, and what NOWWW doesn't list
 * is named rather than hidden.
 *
 * The method comes first, labelled as general knowledge, then what NOWWW has
 * for it. A pilot proposal (a store that has not joined NOWWW) is shown so the
 * plan is complete, with its prices marked indicative and no basket button --
 * the same rule as its own storefront.
 */
export function MealPlanView({ plan }: { plan: MealPlan }) {
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(plan.stores.flatMap((s) => s.items.map((i) => [i.productId, i.quantity]))));
  const [added, setAdded] = useState<Record<string, string>>({});
  const cart = useSession((s) => s.cart);
  const addCartBatch = useSession((s) => s.addCartBatch);

  function put(store: MealPlan["stores"][number], replace = false) {
    const items = store.items.filter((i) => (quantities[i.productId] ?? 0) > 0);
    const result = addCartBatch(items.map(item => ({
        id: item.productId, name: item.name, price: item.unitCents / 100, qty: quantities[item.productId],
        vendor: store.merchant, vendorId: store.vendorId, category: item.category,
      })), plan.constraints, replace);
    if (!result.ok) { setAdded((a) => ({ ...a, [store.vendorId]: `error:${result.message}` })); return; }
    setAdded((a) => ({ ...a, [store.vendorId]: "ok" }));
  }

  const otherStoreInBasket = (vendorId: string) => cart.length > 0 && cart.some((line) => line.vendorId !== vendorId);
  const required = plan.missing.filter((m) => !m.optional);
  const optional = plan.missing.filter((m) => m.optional);
  // Plans saved before recipes existed have none; they still render.
  const recipes = plan.recipes ?? [];

  return (
    <section className="meal-plan" aria-label={plan.title}>
      <h3>{plan.title}</h3>
      <p className="meal-plan-sub">
        {plan.kind === "list" ? "" : `Worked out for ${plan.people} ${plan.people === 1 ? "person" : "people"}. `}Change any quantity before you add it.
      </p>

      {recipes.map((recipe) => (
        <details key={recipe.id} className="meal-plan-recipe" open>
          <summary><ChefHat size={16} aria-hidden /> How to make {recipe.title.toLowerCase()}</summary>
          <p className="meal-plan-sub">
            Serves {recipe.serves} · prep about {recipe.prepMinutes} min · cooking about {recipe.cookMinutes} min.
            {" "}From Noah’s general knowledge — not a NOWWW listing.
          </p>
          <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </details>
      ))}

      {plan.notes.map((note) => <p key={note} role="note" className="meal-plan-note">{note}</p>)}

      {plan.stores.map((store, index) => {
        const subtotal = store.items.reduce((sum, i) => sum + (quantities[i.productId] ?? 0) * i.unitCents, 0);
        const count = store.items.filter((i) => (quantities[i.productId] ?? 0) > 0).length;
        const state = added[store.vendorId];
        return (
          <div key={store.vendorId} className="meal-plan-store">
            <p className="meal-plan-store-head">
              <b>{plan.stores.length > 1 ? `Store ${index + 1} of ${plan.stores.length}: ` : ""}{store.merchant}</b>
              {store.proposalOnly && <span className="meal-plan-proposal">{PILOT_PROPOSAL_TAG}</span>}
            </p>
            <ul>
              {store.items.map((item) => (
                <li key={item.productId}>
                  <div>
                    <b>{item.name}</b>
                    <small>For {item.for.toLowerCase()} · you need {/\d\s*(kg|g|litres?)$/.test(item.need) ? "about " : ""}{item.need}{item.halaalNamed ? " · halaal evidence reviewed" : ""}{!item.sized ? " · check pack size" : ""}{item.indicative ? " · price not confirmed" : ""}</small>
                  </div>
                  <label>
                    <span className="sr-only">Quantity of {item.name}</span>
                    <input type="number" min={0} max={20} inputMode="numeric" className="input-field"
                      value={quantities[item.productId] ?? 0}
                      onChange={(e) => setQuantities((q) => ({ ...q, [item.productId]: Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))) }))} />
                  </label>
                  <span className="meal-plan-price">{formatZar(((quantities[item.productId] ?? 0) * item.unitCents) / 100)}</span>
                </li>
              ))}
            </ul>
            <p className="meal-plan-subtotal">Items {formatZar(subtotal / 100)} <small>before delivery, which you’ll see at checkout</small></p>
            {store.proposalOnly ? (
              <p className="meal-plan-note">{pilotProposalNote(store.merchant)}</p>
            ) : state === "ok" ? (
              <p role="status" className="meal-plan-added"><Check size={16} aria-hidden /> In your basket. <Link href="/order" className="underline">Review and pay at {store.merchant}</Link></p>
            ) : (
              <div className="help-actions">
                {otherStoreInBasket(store.vendorId) ? (
                  <>
                    <p className="meal-plan-note">Your basket holds another store’s items. Pay for those first, or replace them.</p>
                    <button type="button" className="action-secondary" onClick={() => { if (window.confirm("Replace the items in your basket with these?")) put(store, true); }}>
                      Replace my basket with {count === 1 ? "this item" : `these ${count} items`}
                    </button>
                  </>
                ) : (
                  <button type="button" className="action-primary" disabled={!count} onClick={() => put(store)}>
                    <ShoppingBasket size={18} aria-hidden /> {count === 1 ? "Put this item in my basket" : `Put these ${count} items in my basket`}
                  </button>
                )}
              </div>
            )}
            {state?.startsWith("error:") && <p role="alert" className="text-danger">{state.slice(6)}</p>}
          </div>
        );
      })}

      {required.length > 0 && (
        <div className="meal-plan-missing">
          <b>Not on NOWWW near you yet</b>
          <ul>{required.map((m) => <li key={m.item}>{m.item} — about {m.need}{m.reason === "halaal_unverified" ? " (current halaal evidence missing)" : m.reason === "dietary_unverified" ? " (dietary evidence missing)" : m.reason === "quantity_unavailable" ? " (enough packs aren’t available within this order’s limits)" : ""}</li>)}</ul>
        </div>
      )}
      {optional.length > 0 && <p className="meal-plan-sub">Also useful, not listed: {optional.map((m) => m.item.toLowerCase()).join(", ")}.</p>}
    </section>
  );
}
