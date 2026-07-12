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
      >
    >,
  ) => void;
  setLastPrompt: (prompt: string) => void;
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
  city: "Durban",
  role: "" as const,
  onboarded: false,
  cart: [] as CartItem[],
  lastPrompt: "",
};

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      ...empty,
      role: "",
      setProfile: (p) => set(p),
      setLastPrompt: (lastPrompt) => set({ lastPrompt }),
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
      clearSession: () => set({ ...empty, role: "", cart: [] }),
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
