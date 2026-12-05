"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";
import { typeLabel } from "@/components/admin/labels";

type Vendor = {
  id: string;
  businessName: string;
  services: string[];
  user?: { name: string; email: string };
  _count?: { products: number };
};

export default function AdminVendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/api/vendors", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setVendors(data.vendors ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    return () => clearTimeout(initial);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Vendors</h1>
          <p className="mt-1 text-muted">Partner businesses (live)</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {loading && (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {!loading && vendors.length === 0 && (
        <div className="card-surface p-10 text-center text-muted">
          No merchants onboarded yet. Use the merchant onboarding flow to register the authorised store owner.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {vendors.map((v) => (
          <article
            key={v.id}
            className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-6 transition hover:border-primary/30"
          >
            <p className="font-mono text-xs text-muted">{v.id.slice(0, 12)}…</p>
            <h2 className="mt-1 text-lg font-semibold">{v.businessName}</h2>
            <p className="mt-1 text-sm text-muted">
              {v.user?.name} · {v.user?.email}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {v.services.map((s) => (
                <span
                  key={s}
                  className="rounded-md border border-foreground/10 bg-background/40 px-2 py-0.5 text-xs text-muted"
                >
                  {typeLabel(s)}
                </span>
              ))}
            </div>
            <p className="mt-3 text-sm text-muted">
              {v._count?.products ?? 0} products listed
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
