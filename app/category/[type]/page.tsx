"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  Loader2,
  MapPin,
  Package,
  Store,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import {
  CATEGORY_NAV,
  getCategoryMeta,
  type CategoryMeta,
} from "@/lib/categories";
import { cn } from "@/lib/utils";

type Merchant = {
  id: string;
  businessName: string;
  services: string[];
  productCount: number;
  products: Array<{
    id: string;
    name: string;
    price: number;
    category: string;
  }>;
  city: string | null;
  ownerName: string;
};

function MerchantCta({
  meta,
  compact = false,
}: {
  meta: CategoryMeta;
  compact?: boolean;
}) {
  const onboardHref = `/onboard/merchant?vertical=${meta.type}`;
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-2xl border border-white/10",
        compact ? "p-4" : "p-5 sm:p-6",
      )}
      style={{
        background: `linear-gradient(135deg, ${meta.accentSoft}, transparent 60%)`,
        borderColor: `${meta.accent}33`,
      }}
    >
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">
            Own a {meta.title.toLowerCase()} business?
          </p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
            Onboard as a merchant and appear here for customers and Noah.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={onboardHref}>
            <Button
              size="sm"
              className="rounded-full"
              style={{ background: meta.accent, color: "#0a0a0a" }}
            >
              Onboard now
            </Button>
          </Link>
          <Link href={onboardHref}>
            <Button size="sm" variant="outline" className="rounded-full">
              List your business
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

function MerchantSkeleton() {
  return (
    <ul className="space-y-3">
      {[0, 1, 2].map((i) => (
        <li
          key={i}
          className="card-surface animate-pulse space-y-4 p-5 sm:p-6"
        >
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-white/5" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-40 rounded bg-white/5" />
              <div className="h-3 w-24 rounded bg-white/[0.04]" />
            </div>
          </div>
          <div className="space-y-2 border-t border-white/5 pt-3">
            <div className="h-3 w-full rounded bg-white/[0.04]" />
            <div className="h-3 w-3/4 rounded bg-white/[0.04]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function CategoryPage() {
  const params = useParams();
  const typeParam = String(params.type || "").toUpperCase();
  const meta = getCategoryMeta(typeParam);

  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!meta) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/vendors/catalog?service=${encodeURIComponent(meta!.type)}`,
          { cache: "no-store" },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load merchants");
        if (!cancelled) setMerchants(data.merchants || []);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [meta?.type]);

  if (!meta) {
    return (
      <AppShell>
        <div className="container-app max-w-lg py-16 text-center">
          <h1 className="text-2xl font-bold">Category not found</h1>
          <p className="mt-2 text-sm text-zinc-500">
            Try liquor, cannabis, fashion, beauty, or pharmacy.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {CATEGORY_NAV.map((t) => (
              <Link
                key={t}
                href={`/category/${t.toLowerCase()}`}
                className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:border-primary/30 hover:text-primary"
              >
                {t.charAt(0) + t.slice(1).toLowerCase()}
              </Link>
            ))}
          </div>
        </div>
      </AppShell>
    );
  }

  const onboardHref = `/onboard/merchant?vertical=${meta.type}`;

  return (
    <AppShell>
      <div className="relative overflow-hidden">
        {/* Category-tinted hero wash */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72"
          style={{
            background: `radial-gradient(600px 280px at 20% 0%, ${meta.accentSoft}, transparent 70%)`,
          }}
        />

        <div className="container-app relative max-w-3xl py-8 sm:py-10">
          {/* Vertical switcher */}
          <div className="mb-6 flex gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {CATEGORY_NAV.map((t) => {
              const m = getCategoryMeta(t)!;
              const active = m.type === meta.type;
              return (
                <Link
                  key={t}
                  href={`/category/${m.slug}`}
                  className={cn(
                    "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
                    active
                      ? "text-black"
                      : "border border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-white",
                  )}
                  style={
                    active
                      ? { background: m.accent, color: "#0a0a0a" }
                      : undefined
                  }
                >
                  {m.title}
                  {m.ageGated ? " · 18+" : ""}
                </Link>
              );
            })}
          </div>

          {/* Hero */}
          <div className="mb-8">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.18em]"
                style={{ color: meta.accent }}
              >
                Marketplace
              </p>
              {meta.ageGated && <span className="age-badge">18+</span>}
            </div>
            <h1 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
              {meta.title}
            </h1>
            <p className="mt-2 text-base font-medium text-zinc-300 sm:text-lg">
              {meta.headline}
            </p>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-500">
              {meta.description}
            </p>
            {meta.ageGated && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100/90">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Age-gated - valid 18+ ID required on delivery.
              </p>
            )}
          </div>

          <div className="mb-8">
            <MerchantCta meta={meta} />
          </div>

          {loading ? (
            <MerchantSkeleton />
          ) : error ? (
            <div className="card-surface px-6 py-10 text-center">
              <p className="text-sm text-red-400">{error}</p>
              <Button
                className="mt-4 rounded-full"
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Retry
              </Button>
            </div>
          ) : merchants.length === 0 ? (
            <div className="card-surface relative overflow-hidden px-6 py-14 text-center sm:px-10">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-80"
                style={{
                  background: `radial-gradient(400px 200px at 50% 0%, ${meta.accentSoft}, transparent 70%)`,
                }}
              />
              <div className="relative">
                <span
                  className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl"
                  style={{
                    background: meta.accentSoft,
                    color: meta.accent,
                  }}
                >
                  <Store className="h-7 w-7" />
                </span>
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
                  Be first in {meta.title.toLowerCase()}
                </h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-zinc-500">
                  {meta.emptyLead}
                </p>
                <div className="mt-7 flex flex-wrap justify-center gap-2">
                  <Link href={onboardHref}>
                    <Button
                      className="rounded-full"
                      style={{ background: meta.accent, color: "#0a0a0a" }}
                    >
                      Onboard now
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </Link>
                  <Link href={onboardHref}>
                    <Button variant="outline" className="rounded-full">
                      List your business
                    </Button>
                  </Link>
                </div>
                <p className="mt-6 text-xs text-zinc-600">
                  Customers can still request via{" "}
                  <Link
                    href="/agent"
                    className="text-primary hover:underline"
                  >
                    Noah
                  </Link>{" "}
                  or the{" "}
                  <Link
                    href={`/order?type=${meta.type}`}
                    className="text-primary hover:underline"
                  >
                    quick order form
                  </Link>
                  .
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-zinc-500">
                  <span className="font-semibold text-white">
                    {merchants.length}
                  </span>{" "}
                  onboarded merchant
                  {merchants.length === 1 ? "" : "s"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link href={onboardHref}>
                    <Button
                      size="sm"
                      className="rounded-full"
                      style={{ background: meta.accent, color: "#0a0a0a" }}
                    >
                      Onboard now
                    </Button>
                  </Link>
                  <Link href={onboardHref}>
                    <Button size="sm" variant="outline" className="rounded-full">
                      List your business
                    </Button>
                  </Link>
                </div>
              </div>
              <ul className="space-y-3">
                {merchants.map((m) => (
                  <li
                    key={m.id}
                    className="card-surface group p-5 transition hover:border-white/15 sm:p-6"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold"
                          style={{
                            background: meta.accentSoft,
                            color: meta.accent,
                          }}
                        >
                          {m.businessName.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <h2 className="text-lg font-bold tracking-tight">
                            {m.businessName}
                          </h2>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                            {m.city ? (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3" />
                                {m.city}
                              </span>
                            ) : (
                              <span>On nowww</span>
                            )}
                            <span className="text-zinc-700">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Package className="h-3 w-3" />
                              {m.productCount} product
                              {m.productCount === 1 ? "" : "s"}
                            </span>
                          </p>
                        </div>
                      </div>
                      <Link
                        href={`/order?type=${meta.type}&vendor=${encodeURIComponent(m.id)}&merchant=${encodeURIComponent(m.businessName)}`}
                      >
                        <Button
                          size="sm"
                          className="rounded-full"
                          style={{
                            background: meta.accent,
                            color: "#0a0a0a",
                          }}
                        >
                          Order
                          <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                        </Button>
                      </Link>
                    </div>

                    {m.products.length > 0 ? (
                      <ul className="mt-4 divide-y divide-white/5 border-t border-white/10 pt-1">
                        {m.products.map((p) => (
                          <li
                            key={p.id}
                            className="flex items-center justify-between gap-3 py-2.5 text-sm"
                          >
                            <span className="truncate text-zinc-300">
                              {p.name}
                            </span>
                            <Money
                              amount={p.price}
                              size="sm"
                              className="shrink-0"
                            />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-3 text-xs text-zinc-600">
                        Catalogue coming soon - you can still place a request.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Footer actions — merchant CTAs always shown on every category */}
          <div className="mt-10 space-y-4 border-t border-white/10 pt-8 pb-24">
            <MerchantCta meta={meta} compact />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <Link
                href={`/order?type=${meta.type}`}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Quick order form
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/agent"
                className="inline-flex items-center gap-1.5 text-zinc-500 transition hover:text-primary"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Ask Noah
              </Link>
              <Link
                href="/join"
                className="text-zinc-600 transition hover:text-zinc-400"
              >
                All portals
              </Link>
            </div>
          </div>
        </div>

        {/* Sticky merchant actions on every category (above mobile dock) */}
        <div className="fixed inset-x-0 bottom-[4.75rem] z-30 border-t border-white/10 bg-black/90 px-4 py-3 backdrop-blur-xl md:bottom-0">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
            <p className="hidden text-xs text-zinc-500 sm:block">
              Sell in {meta.title}? Join the network.
            </p>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
              <Link href={onboardHref} className="min-w-0 flex-1 sm:flex-none">
                <Button
                  size="sm"
                  className="w-full rounded-full sm:w-auto"
                  style={{ background: meta.accent, color: "#0a0a0a" }}
                >
                  Onboard now
                </Button>
              </Link>
              <Link href={onboardHref} className="min-w-0 flex-1 sm:flex-none">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full rounded-full sm:w-auto"
                >
                  List your business
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
