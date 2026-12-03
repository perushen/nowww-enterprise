"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppRole = "USER" | "VENDOR" | "DRIVER" | "ADMIN";

export type CartItem = {
  id: string;
  name: string;
  price: number;
  qty: number;
  vendor?: string;
  /** Stable merchant identity; older saved baskets may not have one. */
  vendorId?: string;
  category?: string;
};

 type CartAddition = { ok: true; cart: CartItem[] } | { ok: false; message: string };
 type CartInput = Omit<CartItem, "qty"> & { qty?: number };

const cartCommerceType = (category?: string) => {
  const value = category?.trim().toLowerCase();
  if (value === "food" || value === "grocery" || value === "groceries") return "GROCERY";
  if (value === "beauty" || value === "fashion") return value.toUpperCase();
  return null;
};

/** Mirrors checkout's single-merchant and quantity boundaries without repricing. */
export function nextCartAddition(cart: CartItem[], item: CartInput): CartAddition {
  if (!item.vendorId) return { ok: false, message: "Open the merchant storefront before adding this item." };
  if (cart.some((line) => !line.vendorId)) return { ok: false, message: "Your saved basket needs review. Complete or clear it before adding more items." };
  if (cart.some((line) => line.vendorId !== item.vendorId)) {
    const name = cart[0]?.vendor || "another merchant";
    return { ok: false, message: "Your basket is from " + name + ". Complete or clear it before shopping with another merchant." };
  }
  const commerceType = cartCommerceType(item.category);
  if (item.category && !commerceType) return { ok: false, message: "This offering cannot be purchased through basket checkout yet. Open the merchant for available actions." };
  if (commerceType && cart.some((line) => line.category && cartCommerceType(line.category) !== commerceType)) return { ok: false, message: "This item needs a separate category order. Complete or clear your current basket first." };
  const existing = cart.find((line) => line.id === item.id);
  const qty = item.qty ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty + (existing?.qty ?? 0) > 20) return { ok: false, message: "Choose up to 20 of each item per order." };
  if (!existing && cart.length >= 20) return { ok: false, message: "Your basket has 20 different items. Review it before adding more." };
  if (!item.id || !Number.isFinite(item.price) || item.price < 0.5) return { ok: false, message: "This item needs a confirmed catalogue price before it can be added." };
  return { ok: true, cart: existing
    ? cart.map((line) => line.id === item.id ? { ...line, qty: line.qty + qty } : line)
    : [...cart, { ...item, qty }] };
}

/** A recipe is one basket change: a rejected line must never leave half added. */
export function nextCartItems(cart: CartItem[], items: CartInput[]): CartAddition {
  if (!items.length || items.length > 20) return { ok: false, message: "Choose between 1 and 20 different items for your basket." };
  let next = cart;
  for (const item of items) {
    const result = nextCartAddition(next, item);
    if (!result.ok) return result;
    next = result.cart;
  }
  return { ok: true, cart: next };
}

/**
 * Where listings should deliver to. Coordinates, because availability is a
 * distance; and a label, because a person needs to recognise their own address.
 */
export type DeliveryPoint = { lat: number; lng: number; label: string };

 type SavedPlace = {
  label: string;
  address: string;
  lat?: number;
  lng?: number;
};

type SessionState = {
  userId: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  role: AppRole | "";
  onboarded: boolean;
  cart: CartItem[];
  cartNotice: string;
  lastPrompt: string;
  homePlace: SavedPlace | null;
  workPlace: SavedPlace | null;
  location: DeliveryPoint | null;
  setProfile: (
    p: Partial<
      Pick<
        SessionState,
        | "userId"
        | "name"
        | "email"
        | "phone"
        | "city"
        | "role"
        | "onboarded"
        | "homePlace"
        | "workPlace"
        | "location"
      >
    >,
  ) => void;
  setLastPrompt: (prompt: string) => void;
  setSavedPlace: (kind: "home" | "work", place: SavedPlace | null) => void;
  addToCart: (item: CartInput) => CartAddition;
  addCartItems: (items: CartInput[]) => CartAddition;
  clearCart: () => void;
  cartTotal: () => number;
  clearSession: () => void;
  authHeaders: () => Record<string, string>;
};

const empty = {
  userId: "",
  name: "",
  email: "",
  phone: "",
  city: "",
  role: "" as const,
  onboarded: false,
  cart: [] as CartItem[],
  cartNotice: "",
  lastPrompt: "",
  homePlace: null as SavedPlace | null,
  workPlace: null as SavedPlace | null,
  location: null as DeliveryPoint | null,
};

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      ...empty,
      role: "",
      setProfile: (p) => set(state => ({ ...p, ...(state.userId && p.userId !== undefined && p.userId !== state.userId ? { cart: [], cartNotice: "" } : {}) })),
      setLastPrompt: (lastPrompt) => set({ lastPrompt }),
      setSavedPlace: (kind, place) =>
        set(kind === "home" ? { homePlace: place } : { workPlace: place }),
      addToCart: (item) => {
        const result = nextCartAddition(get().cart, item);
        if (result.ok) set({ cart: result.cart, cartNotice: item.name + " added to your basket." });
        else set({ cartNotice: result.message });
        return result;
      },
      addCartItems: (items) => {
        const result = nextCartItems(get().cart, items);
        if (result.ok) set({ cart: result.cart, cartNotice: `${items.length} ${items.length === 1 ? "item" : "items"} added to your basket.` });
        else set({ cartNotice: result.message });
        return result;
      },
      clearCart: () => set({ cart: [], cartNotice: "" }),
      cartTotal: () =>
        get().cart.reduce((sum, i) => sum + i.price * i.qty, 0),
      clearSession: () =>
        set({
          ...empty,
          role: "",
          cart: [],
          homePlace: null,
          workPlace: null,
        }),
      authHeaders: () => {
        const s = get();
        const h: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (s.userId) h["X-Nowww-User-Id"] = s.userId;
        if (s.email) h["X-Nowww-Email"] = s.email;
        return h;
      },
    }),
    { name: "nowww-session-v2", partialize: (state) => ({ ...state, cartNotice: "" }) },
  ),
);

/**
 * What a person is told when the request never got an answer.
 *
 * `fetch` rejects on a dropped connection with the browser's own words --
 * "Failed to fetch" in Chrome, "Load failed" in Safari, "NetworkError when
 * attempting to fetch resource." in Firefox -- and screens that show
 * `error.message` showed exactly that. A read changed nothing, so trying again
 * is safe. Anything else may have reached the server before the reply was
 * lost, so the person is told to check rather than told it failed: "it did not
 * go through" is a guess, and a wrong one duplicates an order. Same wording as
 * the mobile app's publicFetch (mobile/src/request.ts).
 */
export function connectionLostMessage(method = "GET") {
  return method.toUpperCase() === "GET"
    ? "No connection. Check your signal and try again."
    : "Could not reach NOWWW, so we cannot tell whether that went through. Check before trying again.";
}

/**
 * `fetch`, except that a lost connection is reported in words a person can act
 * on rather than the browser's own ("Failed to fetch", "Load failed"). Sends no
 * identity of its own: for routes that must be reached before there is one,
 * such as registration.
 */
export async function reachFetch(input: string, init: RequestInit = {}) {
  try {
    return await fetch(input, init);
  } catch (err) {
    // A caller that aborted on purpose keeps its AbortError, so it can tell a
    // cancel from a failure.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error(connectionLostMessage(init.method));
  }
}

/** Authenticated fetch with demo identity headers */
export async function apiFetch(input: string, init: RequestInit = {}) {
  const headers = {
    ...useSession.getState().authHeaders(),
    ...(init.headers as Record<string, string> | undefined),
  };
  return reachFetch(input, { ...init, headers });
}
