"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, ShoppingBag } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/ui/money";
import { useSession } from "@/lib/store";
import { cn, formatZar } from "@/lib/utils";

const products = [
  {
    id: "prd_braai_pack",
    name: "Braai pack for 6",
    vendor: "FreshMart Umhlanga",
    price: 489,
    tag: "Popular",
    category: "Food",
  },
  {
    id: "prd_milk_2l",
    name: "Full cream milk 2L",
    vendor: "Daily Basket",
    price: 32.99,
    tag: "Essentials",
    category: "Food",
  },
  {
    id: "prd_wine_pair",
    name: "Dinner wine pair (red + white)",
    vendor: "Cellar Door CT",
    price: 269,
    tag: "18+",
    category: "Liquor",
  },
  {
    id: "prd_gin_craft",
    name: "Craft gin 750ml + tonic pack",
    vendor: "Harbour Bottle Store",
    price: 389,
    tag: "18+",
    category: "Liquor",
  },
  {
    id: "prd_beer_case",
    name: "Local craft beer case (12)",
    vendor: "Harbour Bottle Store",
    price: 299,
    tag: "18+",
    category: "Liquor",
  },
  {
    id: "prd_canna_flower",
    name: "Premium flower 3.5g",
    vendor: "Green Room Licensed",
    price: 320,
    tag: "18+",
    category: "Cannabis",
  },
  {
    id: "prd_canna_edibles",
    name: "Edibles pack (low dose)",
    vendor: "Green Room Licensed",
    price: 180,
    tag: "18+",
    category: "Cannabis",
  },
  {
    id: "prd_movie",
    name: "Movie night snack box",
    vendor: "Snack Hub",
    price: 159,
    tag: "Tonight",
    category: "Food",
  },
  {
    id: "prd_veg",
    name: "Weekly veg box",
    vendor: "Farm Gate",
    price: 220,
    tag: "Fresh",
    category: "Food",
  },
  {
    id: "prd_pharma",
    name: "Cold & flu kit",
    vendor: "Clicks Express",
    price: 145,
    tag: "Pharma",
    category: "Pharma",
  },
  {
    id: "prd_pharma_vitamins",
    name: "Daily multivitamin (60)",
    vendor: "Dis-Chem Express",
    price: 189,
    tag: "Wellness",
    category: "Pharma",
  },
  {
    id: "prd_pharma_script",
    name: "Chronic script refill (slot)",
    vendor: "Clicks Scripts",
    price: 95,
    tag: "Script",
    category: "Pharma",
  },
  {
    id: "prd_fashion_tee",
    name: "Premium cotton tee",
    vendor: "Urban Thread Durban",
    price: 349,
    tag: "New",
    category: "Fashion",
  },
  {
    id: "prd_fashion_sneaker",
    name: "Street sneakers",
    vendor: "Kicks Hub Gateway",
    price: 1299,
    tag: "Hot",
    category: "Fashion",
  },
  {
    id: "prd_beauty_serum",
    name: "Vitamin C serum 30ml",
    vendor: "Glow Lab",
    price: 420,
    tag: "Beauty",
    category: "Beauty",
  },
  {
    id: "prd_beauty_kit",
    name: "Everyday makeup kit",
    vendor: "Beauty Bar Umhlanga",
    price: 599,
    tag: "Beauty",
    category: "Beauty",
  },
];

const tabs = [
  "All",
  "Food",
  "Beauty",
  "Liquor",
  "Cannabis",
  "Fashion",
  "Pharma",
] as const;

export default function FeedPage() {
  const addToCart = useSession((s) => s.addToCart);
  const cart = useSession((s) => s.cart);
  const total = useSession((s) => s.cartTotal());
  const [tab, setTab] = useState<(typeof tabs)[number]>("All");

  const filtered = useMemo(
    () =>
      tab === "All" ? products : products.filter((p) => p.category === tab),
    [tab],
  );

  return (
    <AppShell>
      <div className="container-app py-6 sm:py-8 lg:py-10">
        <PageHeader
          title="Feed"
          description="Groceries, beauty, liquor, cannabis, fashion and pharma near you."
          action={
            cart.length > 0 ? (
              <Link href="/order?type=GROCERY">
                <Button>
                  <ShoppingBag className="h-4 w-4" />
                  Checkout {formatZar(total)}
                </Button>
              </Link>
            ) : undefined
          }
        />

        <div className="mb-6 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
                tab === t
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white",
              )}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <div
              key={p.id}
              className="card-surface flex flex-col p-4 sm:p-5"
            >
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-zinc-500">
                    {p.vendor}
                  </p>
                  <h2 className="mt-0.5 font-semibold tracking-tight">
                    {p.name}
                  </h2>
                </div>
                <span
                  className={
                    p.tag === "18+"
                      ? "age-badge shrink-0"
                      : "shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-semibold text-primary"
                  }
                >
                  {p.tag}
                </span>
              </div>
              <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                <Money amount={p.price} />
                <Button
                  size="sm"
                  onClick={() =>
                    addToCart({
                      id: p.id,
                      name: p.name,
                      price: p.price,
                      qty: 1,
                    })
                  }
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </div>
            </div>
          ))}
        </div>

        {filtered.length === 0 && (
          <p className="py-12 text-center text-sm text-zinc-500">
            No products in this category yet.
          </p>
        )}

        <p className="mt-10 text-center text-xs text-zinc-600">
          Liquor and cannabis: 18+ only. Licensed partners. Please consume
          responsibly.
        </p>
      </div>
    </AppShell>
  );
}
