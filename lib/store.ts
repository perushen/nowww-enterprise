"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { NoahConstraints } from "@/lib/noah-constraints";
import { mergeNoahConstraints } from "@/lib/noah-constraints";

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

/** Validate the entire selection first: no partial local cart or one request per ingredient. */
export function nextCartBatch(cart: CartItem[], items: CartInput[]): CartAddition {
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
  cartVersion: number | null;
  cartConstraints?: NoahConstraints;
  setCartConstraints: (constraints?: NoahConstraints) => void;
  hydrateCart: () => Promise<void>;
  flushCart: () => Promise<number>;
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
  addCartBatch: (items: CartInput[], constraints?: NoahConstraints, replace?: boolean) => CartAddition;
  clearCart: (reset?: boolean) => void;
  clearConfirmedDraft: () => void;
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
  cartVersion: null as number | null,
  cartConstraints: undefined as NoahConstraints | undefined,
  lastPrompt: "",
  homePlace: null as SavedPlace | null,
  workPlace: null as SavedPlace | null,
  location: null as DeliveryPoint | null,
};

export const useSession = create<SessionState>()(
  persist(
    (set, get): SessionState => ({
      ...empty,
      role: "",
      setProfile: (p) => {
        const changedOwner = p.userId !== undefined && p.userId !== get().userId;
        if (changedOwner) resetSharedWriter();
        set({ ...p, ...(changedOwner ? { cartVersion: null, ...(get().userId ? { cart: [], cartConstraints: undefined } : {}) } : {}) });
      },
      setCartConstraints: (cartConstraints) => set({ cartConstraints }),
      hydrateCart: hydrateSharedBasket,
      flushCart: flushSharedBasket,
      setLastPrompt: (lastPrompt) => set({ lastPrompt }),
      setSavedPlace: (kind, place) =>
        set(kind === "home" ? { homePlace: place } : { workPlace: place }),
      addToCart: (item) => {
        const result = nextCartAddition(get().cart, item);
        if (result.ok) { set({ cart: result.cart, cartNotice: item.name + " added to your basket." }); queueSharedBasket(); }
        else set({ cartNotice: result.message });
        return result;
      },
      addCartBatch: (items, constraints, replace = false) => {
        const result = nextCartBatch(replace ? [] : get().cart, items);
        if (result.ok) {
          set({ cart: result.cart, cartNotice: "Items added to your basket.", cartConstraints: mergeNoahConstraints(get().cartConstraints ?? {}, constraints ?? {}) });
          queueSharedBasket();
        } else set({ cartNotice: result.message });
        return result;
      },
      clearCart: (reset = true) => { set({ cart: [], cartNotice: "", ...(reset ? { cartConstraints: undefined } : {}) }); queueSharedBasket(reset); },
      // Confirmation already consumed the server cart atomically. Never write a stale empty draft over it.
      clearConfirmedDraft: () => { set({ cart: [], cartVersion: null, cartNotice: "" }); },
      cartTotal: () =>
        get().cart.reduce((sum, i) => sum + i.price * i.qty, 0),
      clearSession: () => {
        resetSharedWriter();
        set({
          ...empty,
          role: "",
          cart: [],
          homePlace: null,
          workPlace: null,
        });
      },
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
    { name: "nowww-session-v2", partialize: (state) => ({ ...state, cartNotice: "", cartVersion: null }) },
  ),
);

// Serialise this browser's edits; the server's version still arbitrates other tabs and WhatsApp.
let sharedWrites: Promise<void> = Promise.resolve();
let sharedWriteError: Error | null = null;
let sharedEpoch = 0;
function resetSharedWriter() { sharedEpoch++; sharedWriteError = null; }
export async function hydrateSharedBasket() {
  const before = useSession.getState();
  const { loadSharedCart, assertSharedCatalogue } = await import("@/lib/client-cart");
  const loaded = await loadSharedCart();
  if (!loaded) return;
  const state = useSession.getState();
  if (state.cartVersion !== before.cartVersion || state.userId !== before.userId || JSON.stringify(state.cart) !== JSON.stringify(before.cart)) return;
  try { assertSharedCatalogue(loaded); }
  catch (error) { useSession.setState({ cartVersion: null, cartNotice: error instanceof Error ? error.message : "Review the complete basket." }); throw error; }
  const cart = loaded.cart.items.flatMap(item => {
    const p = loaded.products.find(p => p.id === item.productId);
    return p ? [{ id: p.id, name: p.name, price: p.priceCents / 100, qty: item.quantity, vendor: p.merchant, vendorId: p.vendorId, category: p.category }] : [];
  });
  // Adopt an existing shared draft. An anonymous local draft is imported only into an empty shared cart.
  useSession.setState({ cartVersion: loaded.cart.version, cartConstraints: loaded.cart.constraints, userId: loaded.cart.userId,
    ...(loaded.cart.items.length || !state.cart.length || state.userId && state.userId !== loaded.cart.userId ? { cart } : {}) });
}
function queueSharedBasket(reset = false) {
  const snapshot = useSession.getState();
  if (!snapshot.userId) return; // Anonymous drafts remain local until sign-in.
  const epoch = sharedEpoch;
  const items = snapshot.cart.map(i => ({ productId: i.id, quantity: i.qty }));
  sharedWrites = sharedWrites.then(async () => {
    if (epoch !== sharedEpoch || snapshot.userId !== useSession.getState().userId) return;
    const { loadSharedCart, saveSharedCart } = await import("@/lib/client-cart");
    let version = useSession.getState().cartVersion;
    if (version === null) {
      const loaded = await loadSharedCart();
      if (!loaded) throw new Error("Sign in before saving your shared basket.");
      if (loaded.cart.userId !== snapshot.userId) throw new Error("Your signed-in account changed. Reload and review its basket before continuing.");
      if (!reset && loaded.cart.items.length && JSON.stringify(loaded.cart.items) !== JSON.stringify(items)) throw new Error("Your shared basket changed. Reload it and review the current items.");
      version = loaded.cart.version;
    }
    const saved = await saveSharedCart(version, items, snapshot.cartConstraints, reset);
    if (snapshot.userId !== useSession.getState().userId) return;
    useSession.setState({ cartVersion: saved.version, cartConstraints: saved.constraints });
    sharedWriteError = null;
  }).catch(error => {
    if (snapshot.userId !== useSession.getState().userId || epoch !== sharedEpoch) return;
    sharedEpoch++;
    sharedWriteError = error instanceof Error ? error : new Error("Your basket could not be saved. Reload it.");
    useSession.setState({ cartVersion: null, cartNotice: sharedWriteError.message });
  });
}
async function flushSharedBasket(): Promise<number> {
  await sharedWrites;
  if (sharedWriteError) { const error = sharedWriteError; sharedWriteError = null; await hydrateSharedBasket(); throw error; }
  if (useSession.getState().cartVersion === null) {
    const before = JSON.stringify(useSession.getState().cart.map(i => ({ productId: i.id, quantity: i.qty })));
    await hydrateSharedBasket();
    const state = useSession.getState();
    if (state.cartVersion === null) throw new Error("Sign in to review your shared basket.");
    if (JSON.stringify(state.cart.map(i => ({ productId: i.id, quantity: i.qty }))) !== before) throw new Error("Your shared basket changed. Review the loaded items before continuing.");
    queueSharedBasket();
    await sharedWrites;
    if (sharedWriteError) throw sharedWriteError;
  }
  return useSession.getState().cartVersion!;
}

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
