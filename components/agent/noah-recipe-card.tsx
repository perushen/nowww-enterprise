"use client";

import Link from "next/link";
import { ChefHat, Check, ShoppingBasket, Trash2 } from "lucide-react";
import { useSession } from "@/lib/store";
import type { NoahMessage, NoahRecipe } from "./use-noah";
import styles from "./noah-conversation.module.css";

const money = (amount: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(amount);

export function NoahRecipeCard({ recipe, onRequest, disabled }: { recipe: NoahRecipe; onRequest?: (text: string) => void; disabled: boolean }) {
  return <section className={styles.recipeCard} aria-label={`Recipe: ${recipe.title}`}>
    <div className={styles.cardHeading}><ChefHat size={19} aria-hidden /><h3>{recipe.title}</h3><span className={styles.status}>Serves {recipe.servings}</span></div>
    <p className={styles.freshness}>Cooking guidance from Noah. Recipe amounts describe what to cook; listed products and pack quantities are checked separately.</p>
    <h4>Ingredients for {recipe.servings} {recipe.servings === 1 ? "person" : "people"}</h4>
    <ul className={styles.ingredients}>{recipe.ingredients.map((ingredient, index) => <li key={index}><span>{ingredient.name}</span><strong>{ingredient.amount === null ? "" : new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 2 }).format(ingredient.amount)}{ingredient.unit ? ` ${ingredient.unit}` : ""}</strong></li>)}</ul>
    <details className={styles.recipeMethod}><summary>How to make it · {recipe.steps.length} steps</summary><ol>{recipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol></details>
    {!!recipe.missingIngredients.length && <p className={styles.missing}><strong>Not matched in the catalogue:</strong> {recipe.missingIngredients.join(", ")}. These have not been added to a basket.</p>}
    {onRequest && <button type="button" className="action-secondary" disabled={disabled} onClick={() => onRequest(`Add the ingredients for ${recipe.title}, for ${recipe.servings} people, to my basket.`)}><ShoppingBasket size={17} aria-hidden />Add ingredients to my basket</button>}
  </section>;
}

/** The same persisted basket used by merchant storefronts and /order. */
export function NoahBasketReview({ messages }: { messages: NoahMessage[] }) {
  const owner = useSession(state => state.userId);
  const cart = useSession(state => state.cart);
  const clearCart = useSession(state => state.clearCart);
  const latest = messages.filter(message => message.basketUpdate).at(-1)?.basketUpdate;
  if (!latest) return null;
  function quantity(id: string, value: number) {
    if (owner !== useSession.getState().userId || !Number.isInteger(value) || value < 0 || value > 20) return;
    useSession.setState(state => ({ cart: state.cart.flatMap(item => item.id !== id ? [item] : value ? [{ ...item, qty: value }] : []), cartNotice: "" }));
  }
  const indicative = cart.some(item => messages.flatMap(message => message.products || []).find(product => product.id === item.id)?.priceConfirmed !== true);
  return <section className={styles.basketCard} aria-label="Recipe basket review">
    <div className={styles.cardHeading}><ShoppingBasket size={19} aria-hidden /><h3>Your basket</h3>{cart.length > 0 && <span className={styles.status}>{cart.length} {cart.length === 1 ? "item" : "items"}</span>}</div>
    <p role="status" className={styles.basketReceipt}>{latest.status === "added" && <Check size={16} aria-hidden />}{latest.message}</p>
    {cart.length ? <>
      <p className={styles.freshness}>{cart[0].vendor} · No order or payment has been created.</p>
      <ul className={styles.basketLines}>{cart.map(item => <li key={item.id}><div><strong>{item.name}</strong><span>{money(item.price * item.qty)}</span></div><label><span className="sr-only">Basket quantity for {item.name}</span><input className="input-field" aria-label={`Basket quantity for ${item.name}`} type="number" min={0} max={20} inputMode="numeric" value={item.qty} onChange={event => quantity(item.id, Number(event.target.value))} /></label><button type="button" aria-label={`Remove ${item.name} from basket`} onClick={() => quantity(item.id, 0)}><Trash2 size={17} aria-hidden /></button></li>)}</ul>
      <p className={styles.basketTotal}>Items subtotal <strong>{money(cart.reduce((total, item) => total + item.price * item.qty, 0))}</strong></p>
      <p className={styles.freshness}>{indicative ? "Prices are indicative until reviewed. " : ""}Current prices, availability and delivery fees are checked at checkout. Review missing ingredients in the recipe.</p>
      <div className={styles.basketActions}><Link href="/order" className="action-primary">Review basket and delivery</Link><button type="button" className="action-secondary" onClick={clearCart}>Clear basket</button></div>
    </> : <p>Your basket is empty. Ask Noah to add ingredients when you’re ready.</p>}
  </section>;
}
