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
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { getCategoryMeta } from "@/lib/categories";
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
          <Link
            href="/"
            className="mt-6 inline-flex text-sm font-semibold text-primary"
          >
            Back home
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="container-app max-w-3xl py-8 sm:py-10">
        <div className="mb-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
              Category
            </p>
            {meta.ageGated && <span className="age-badge">18+</span>}
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {meta.title}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-500 sm:text-base">
            {meta.headline}. {meta.description}
          </p>
          {meta.ageGated && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-100/90">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Age-gated vertical - valid 18+ ID required on delivery.
            </p>
          )}
        </div>

        {/* Merchant CTA strip - always visible */}
        <div className="mb-8 rounded-2xl border border-primary/20 bg-primary/[0.07] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-white">
                Own a {meta.title.toLowerCase()} business?
              </p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Onboard as a merchant and appear in this category for customers
                and Noah.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/onboard/merchant">
                <Button size="sm" className="rounded-full">
                  Onboard now
                </Button>
              </Link>
              <Link href="/onboard/merchant">
                <Button size="sm" variant="outline" className="rounded-full">
                  List your business
                </Button>
              </Link>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : error ? (
          <p className="text-center text-sm text-red-400">{error}</p>
        ) : merchants.length === 0 ? (
          <div className="card-surface px-6 py-14 text-center">
            <Store className="mx-auto mb-4 h-10 w-10 text-zinc-600" />
            <h2 className="text-xl font-bold tracking-tight">
              No merchants yet
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-zinc-500">
              {meta.emptyLead}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href="/onboard/merchant">
                <Button className="rounded-full">
                  Onboard now
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/onboard/merchant">
                <Button variant="outline" className="rounded-full">
                  List your business
                </Button>
              </Link>
              <Link href={`/order?type=${meta.type}`}>
                <Button variant="ghost" className="rounded-full">
                  Quick order form
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-zinc-500">
              {merchants.length} onboarded merchant
              {merchants.length === 1 ? "" : "s"}
            </p>
            <ul className="space-y-3">
              {merchants.map((m) => (
                <li key={m.id} className="card-surface p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                          <Store className="h-5 w-5" />
                        </span>
                        <div>
                          <h2 className="text-lg font-bold tracking-tight">
                            {m.businessName}
                          </h2>
                          <p className="flex items-center gap-1 text-xs text-zinc-500">
                            {m.city ? (
                              <>
                                <MapPin className="h-3 w-3" />
                                {m.city}
                              </>
                            ) : (
                              "On nowww"
                            )}
                            <span className="text-zinc-700">·</span>
                            <Package className="h-3 w-3" />
                            {m.productCount} product
                            {m.productCount === 1 ? "" : "s"}
                          </p>
                        </div>
                      </div>
                    </div>
                    <Link
                      href={`/order?type=${meta.type}&vendor=${encodeURIComponent(m.id)}&merchant=${encodeURIComponent(m.businessName)}`}
                    >
                      <Button size="sm" className="rounded-full">
                        Order
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </div>

                  {m.products.length > 0 && (
                    <ul className="mt-4 divide-y divide-white/5 border-t border-white/10 pt-3">
                      {m.products.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center justify-between gap-3 py-2 text-sm"
                        >
                          <span className="truncate text-zinc-300">{p.name}</span>
                          <Money amount={p.price} className="shrink-0" />
                        </li>
                      ))}
                    </ul>
                  )}

                  {m.products.length === 0 && (
                    <p className="mt-3 text-xs text-zinc-600">
                      Catalogue coming soon - you can still place a request.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-10 flex flex-wrap gap-3 border-t border-white/10 pt-8 text-sm">
          <Link
            href={`/order?type=${meta.type}`}
            className={cn(
              "inline-flex items-center gap-1 font-medium text-primary hover:underline",
            )}
          >
            Open quick order form
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/agent"
            className="inline-flex items-center gap-1 text-zinc-500 hover:text-primary"
          >
            Ask Noah
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
