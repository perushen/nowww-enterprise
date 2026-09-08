"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Car,
  Heart,
  Hotel,
  Package,
  Pill,
  Plane,
  Shirt,
  ShoppingBag,
  Sparkles,
  Wine,
} from "lucide-react";

type Tile = {
  href: string;
  title: string;
  body: string;
  icon: typeof Car;
  tone: string;
  /** 18+ ID check on delivery */
  age?: boolean;
  merchant?: boolean;
  vertical?: string;
};

/** Everyday offerings - the default view. */
const GENERAL: Tile[] = [
  {
    href: "/ride",
    title: "Rides",
    body: "Go anywhere - airport, taxi, school runs.",
    icon: Car,
    tone: "bg-sky-400/15 text-sky-300",
  },
  {
    href: "/feed",
    title: "Feed",
    body: "Food, groceries, braai and coffee.",
    icon: ShoppingBag,
    tone: "bg-lime-400/15 text-lime-300",
    merchant: true,
    vertical: "GROCERY",
  },
  {
    href: "/category/fashion",
    title: "Fashion",
    body: "Apparel, sneakers and streetwear.",
    icon: Shirt,
    tone: "bg-fuchsia-400/15 text-fuchsia-300",
    merchant: true,
    vertical: "FASHION",
  },
  {
    href: "/category/beauty",
    title: "Beauty",
    body: "Skincare, makeup and fragrance.",
    icon: Heart,
    tone: "bg-rose-400/15 text-rose-300",
    merchant: true,
    vertical: "BEAUTY",
  },
  {
    href: "/category/delivery",
    title: "Delivery & errands",
    body: "Parcels, collect, buy & bring.",
    icon: Package,
    tone: "bg-zinc-400/15 text-muted",
    merchant: true,
    vertical: "DELIVERY",
  },
  {
    href: "/category/grocery",
    title: "Groceries",
    body: "Essentials and weekly stock-ups.",
    icon: ShoppingBag,
    tone: "bg-lime-400/15 text-lime-200",
    merchant: true,
    vertical: "GROCERY",
  },
  {
    href: "/order?type=HOTEL",
    title: "Stay",
    body: "Hotels and short stays.",
    icon: Hotel,
    tone: "bg-violet-400/15 text-violet-300",
  },
  {
    href: "/order?type=FLIGHT",
    title: "Fly",
    body: "Flights, domestic and beyond.",
    icon: Plane,
    tone: "bg-cyan-400/15 text-cyan-300",
  },
  {
    href: "/agent",
    title: "Noah",
    body: "Personal concierge - multi-service in one ask.",
    icon: Sparkles,
    tone: "bg-primary/12 text-primary",
  },
];

/** Regulated offerings - licensed merchants, kept on their own tab. */
const LICENSED: Tile[] = [
  {
    href: "/category/liquor",
    title: "Liquor",
    body: "Wine, spirits, beer, ice & mixers.",
    icon: Wine,
    tone: "bg-amber-400/15 text-warning",
    age: true,
    merchant: true,
    vertical: "LIQUOR",
  },
  {
    href: "/category/pharmacy",
    title: "Pharmacy",
    body: "Scripts, OTC, vitamins and wellness.",
    icon: Pill,
    tone: "bg-sky-400/15 text-sky-300",
    merchant: true,
    vertical: "PHARMACY",
  },
];

const TABS = [
  { id: "general", label: "General" },
  { id: "licensed", label: "Licensed 18+" },
] as const;

export function OfferingsGrid() {
  const [tab, setTab] = useState<"general" | "licensed">("general");
  const tiles = tab === "licensed" ? LICENSED : GENERAL;

  return (
    <div>
      <div
        role="tablist"
        aria-label="Offering type"
        className="mb-5 inline-flex rounded-full border border-foreground/12 bg-foreground/[0.03] p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={
              tab === t.id
                ? "rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition"
                : "rounded-full px-4 py-2 text-sm font-semibold text-muted transition hover:text-foreground"
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "licensed" ? (
        <p className="mb-6 max-w-2xl text-sm leading-relaxed text-muted">
          Licensed merchants only. liquor require a valid{" "}
          <strong className="text-muted">18+ ID check</strong> on delivery;
          pharmacy items may require a valid script.{" "}
          <Link
            href="/licensed"
            className="font-semibold text-primary hover:underline"
          >
            About the licensed store
          </Link>
        </p>
      ) : (
        <p className="mb-6 max-w-2xl text-sm leading-relaxed text-muted">
          Mobility, meals, fashion, care, parcels, stay and fly. Regulated goods
          live on the{" "}
          <button
            type="button"
            onClick={() => setTab("licensed")}
            className="font-semibold text-primary hover:underline"
          >
            Licensed 18+ tab
          </button>
          .
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {tiles.map(({ href, title, body, icon: Icon, tone, age, merchant, vertical }) => (
          <div
            key={href + title}
            className="surface-panel flex flex-col gap-3 p-5 sm:p-6"
          >
            <Link href={href} className="group flex items-center gap-4 transition">
              <span
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone}`}
              >
                <Icon className="h-6 w-6" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold tracking-tight">{title}</h3>
                  {age && <span className="age-badge">18+</span>}
                </div>
                <p className="mt-1 text-sm text-muted">{body}</p>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-primary" />
            </Link>
            {merchant && vertical && (
              <div className="flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
                <Link
                  href={`/onboard/merchant?vertical=${vertical}`}
                  className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-[11px] font-semibold text-primary-foreground transition hover:bg-[#33ffb2]"
                >
                  Onboard now
                </Link>
                <Link
                  href={`/onboard/merchant?vertical=${vertical}`}
                  className="inline-flex h-8 items-center rounded-full border border-foreground/15 px-3 text-[11px] font-semibold text-muted transition hover:border-primary/40 hover:text-primary"
                >
                  List your business
                </Link>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
