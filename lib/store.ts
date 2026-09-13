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
};

/**
 * Where listings should deliver to. Coordinates, because availability is a
 * distance; and a label, because a person needs to recognise their own address.
 */
export type DeliveryPoint = { lat: number; lng: number; label: string };

export type SavedPlace = {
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
  addToCart: (item: Omit<CartItem, "qty"> & { qty?: number }) => void;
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
      setProfile: (p) => set(p),
      setLastPrompt: (lastPrompt) => set({ lastPrompt }),
      setSavedPlace: (kind, place) =>
        set(kind === "home" ? { homePlace: place } : { workPlace: place }),
      addToCart: (item) =>
        set((s) => {
          const existing = s.cart.find((c) => c.id === item.id);
          if (existing) {
            return {
              cart: s.cart.map((c) =>
                c.id === item.id
                  ? { ...c, qty: c.qty + (item.qty ?? 1) }
                  : c,
              ),
            };
          }
          return {
            cart: [...s.cart, { ...item, qty: item.qty ?? 1 }],
          };
        }),
      clearCart: () => set({ cart: [] }),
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
    { name: "nowww-session-v2" },
  ),
);

/** Authenticated fetch with demo identity headers */
export async function apiFetch(input: string, init: RequestInit = {}) {
  const headers = {
    ...useSession.getState().authHeaders(),
    ...(init.headers as Record<string, string> | undefined),
  };
  return fetch(input, { ...init, headers });
}
