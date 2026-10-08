"use client";
import { apiFetch } from "@/lib/store";
import type { CartState, CartItem } from "@/lib/commerce-cart";
import type { CommerceProduct } from "@/lib/agent-commerce";
import type { NoahConstraints } from "@/lib/noah-constraints";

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
