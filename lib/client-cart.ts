"use client";
import { apiFetch } from "@/lib/store";
import type { CartState, CartItem } from "@/lib/commerce-cart";
import type { CommerceProduct } from "@/lib/agent-commerce";
import type { NoahConstraints } from "@/lib/noah-constraints";

export function assertSharedCatalogue(loaded: { cart: CartState; products: CommerceProduct[] }) {
  if (loaded.cart.items.some(item => !loaded.products.some(product => product.id === item.productId && !product.proposalOnly))) {
    throw new Error("A saved basket item is no longer available to order. Nothing was removed. Review the complete plan or explicitly clear the basket before continuing.");
  }
}

export async function loadSharedCart() {
  const response = await apiFetch("/api/agent/cart");
  if (response.status === 401) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Your shared basket could not load.");
  return data as { cart: CartState; products: CommerceProduct[] };
}
export async function saveSharedCart(version: number, items: CartItem[], constraints?: NoahConstraints, reset = false) {
  const response = await apiFetch("/api/agent/cart", { method: "PUT", body: JSON.stringify({ version, items, ...(constraints ? { constraints } : {}), ...(reset ? { reset } : {}) }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Your shared basket could not be saved. Reload before trying again.");
  return data.cart as CartState;
}
