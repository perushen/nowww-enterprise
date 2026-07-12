"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type CartItem = {
  id: string;
  name: string;
  price: number;
  qty: number;
  vendor?: string;
};

type SessionState = {
  name: string;
  email: string;
  phone: string;
  city: string;
  cart: CartItem[];
  lastPrompt: string;
  setProfile: (p: Partial<Pick<SessionState, "name" | "email" | "phone" | "city">>) => void;
  setLastPrompt: (prompt: string) => void;
  addToCart: (item: Omit<CartItem, "qty"> & { qty?: number }) => void;
  clearCart: () => void;
  cartTotal: () => number;
};

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      name: "",
      email: "",
      phone: "",
      city: "Durban",
      cart: [],
      lastPrompt: "",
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
    }),
    { name: "nowww-session" },
  ),
);
