"use client";

import Link from "next/link";
import { Plus, ShoppingBag } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/store";

const products = [
  {
    id: "prd_braai_pack",
    name: "Braai pack for 6",
    vendor: "FreshMart Umhlanga",
    price: 489,
    tag: "Popular",
  },
  {
    id: "prd_milk_2l",
    name: "Full cream milk 2L",
    vendor: "Daily Basket",
    price: 32.99,
    tag: "Essentials",
  },
  {
    id: "prd_wine_pair",
    name: "Dinner wine pair (red + white)",
    vendor: "Cellar Door CT",
    price: 269,
    tag: "Pairing",
  },
  {
    id: "prd_movie",
    name: "Movie night snack box",
    vendor: "Snack Hub",
    price: 159,
    tag: "Tonight",
  },
  {
    id: "prd_veg",
    name: "Weekly veg box",
    vendor: "Farm Gate",
    price: 220,
    tag: "Fresh",
  },
  {
    id: "prd_pharma",
    name: "Cold & flu kit",
    vendor: "Clicks Express",
    price: 145,
    tag: "Pharmacy",
  },
];

export default function FeedPage() {
  const addToCart = useSession((s) => s.addToCart);
  const cart = useSession((s) => s.cart);
  const total = useSession((s) => s.cartTotal());

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Feed</h1>
            <p className="mt-1 text-gray-400">
              Groceries, meals and essentials near you.
            </p>
          </div>
          {cart.length > 0 && (
            <Link href="/order?type=GROCERY">
              <Button>
                <ShoppingBag className="h-4 w-4" />
                Checkout R {total.toFixed(2)}
              </Button>
            </Link>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <article key={p.id} className="card-surface flex flex-col p-5">
              <span className="mb-3 w-fit rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                {p.tag}
              </span>
              <h2 className="text-lg font-semibold">{p.name}</h2>
              <p className="mt-1 text-sm text-gray-500">{p.vendor}</p>
              <div className="mt-auto flex items-center justify-between pt-5">
                <p className="text-lg font-bold text-primary">
                  R {p.price.toFixed(2)}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    addToCart({
                      id: p.id,
                      name: p.name,
                      price: p.price,
                      vendor: p.vendor,
                    })
                  }
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
