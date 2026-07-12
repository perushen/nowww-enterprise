"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PortalShell } from "@/components/portals/portal-shell";
import { Button } from "@/components/ui/button";
import { useSession, apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

const nav = [
  { href: "/merchant", label: "Dashboard" },
  { href: "/join", label: "All portals" },
];

type Product = {
  id: string;
  name: string;
  price: number;
  category: string;
  available: boolean;
};

export default function MerchantPortalPage() {
  const session = useSession();
  const router = useRouter();
  const [vendor, setVendor] = useState<{
    id: string;
    businessName: string;
    services: string[];
    products?: Product[];
  } | null>(null);
  const [demand, setDemand] = useState<
    Array<{ id: string; type: string; total: number; status: string }>
  >([]);
  const [metrics, setMetrics] = useState<{
    productCount: number;
    weekDemand: number;
    weekGmvPaid: number;
  } | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Beauty");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signedIn = Boolean(session.userId && session.role === "VENDOR");

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    setError(null);
    const res = await apiFetch("/api/vendors/me");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }
    setVendor(data.vendor);
    setDemand(data.recentDemand || []);
    setMetrics(data.metrics || null);
  }, [signedIn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch("/api/vendors/products", {
        method: "POST",
        body: JSON.stringify({
          name,
          price: Number(price),
          category,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setName("");
      setPrice("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleProduct(p: Product) {
    await apiFetch("/api/vendors/products", {
      method: "PATCH",
      body: JSON.stringify({ id: p.id, available: !p.available }),
    });
    await refresh();
  }

  useEffect(() => {
    if (!signedIn) router.replace("/onboard/merchant");
  }, [signedIn, router]);

  if (!signedIn) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-zinc-500">
        Opening merchant onboarding…
      </div>
    );
  }

  return (
    <PortalShell title="Merchant" accent="#fbbf24" nav={nav}>
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {vendor?.businessName || "Your store"}
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Verticals: {(vendor?.services || []).join(", ") || "—"}
          </p>
        </div>

        {metrics && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Products
              </p>
              <p className="mt-1 text-xl font-bold">{metrics.productCount}</p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Demand 7d
              </p>
              <p className="mt-1 text-xl font-bold">{metrics.weekDemand}</p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                Paid GMV
              </p>
              <p className="mt-1 text-sm font-bold text-primary">
                {formatZar(metrics.weekGmvPaid)}
              </p>
            </div>
          </div>
        )}

        {error && (
          <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-300">
            {error}
          </p>
        )}

        <section className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 className="mb-3 text-lg font-semibold">Add product</h2>
            <form onSubmit={addProduct} className="card-surface space-y-3 p-5">
              <input
                className="input-field"
                placeholder="Product name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <input
                className="input-field"
                placeholder="Price (ZAR)"
                type="number"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
              <select
                className="input-field appearance-none"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {[
                  "Beauty",
                  "Liquor",
                  "Cannabis",
                  "Fashion",
                  "Food",
                  "Pharma",
                  "Grocery",
                  "Other",
                ].map((c) => (
                  <option key={c} value={c} className="bg-black">
                    {c}
                  </option>
                ))}
              </select>
              <Button type="submit" disabled={busy} className="w-full">
                Add to catalogue
              </Button>
            </form>
          </div>

          <div>
            <h2 className="mb-3 text-lg font-semibold">Local demand</h2>
            <p className="mb-3 text-xs text-zinc-500">
              Recent bookings in your verticals (live marketplace signal).
            </p>
            <ul className="space-y-2">
              {demand.length === 0 && (
                <li className="text-sm text-zinc-500">No recent demand yet.</li>
              )}
              {demand.slice(0, 8).map((d) => (
                <li
                  key={d.id}
                  className="flex justify-between rounded-xl border border-white/10 px-3 py-2 text-sm"
                >
                  <span>
                    {d.type} · {d.status}
                  </span>
                  <span className="text-primary">{formatZar(d.total)}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold">Your products</h2>
          {(vendor?.products || []).length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-zinc-500">
              No products yet. Add beauty, liquor, fashion or food items above.
            </div>
          ) : (
            <ul className="space-y-2">
              {(vendor?.products || []).map((p) => (
                <li
                  key={p.id}
                  className="card-surface flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-zinc-500">
                      {p.category} · {p.available ? "Available" : "Hidden"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-primary">
                      {formatZar(p.price)}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleProduct(p)}
                    >
                      {p.available ? "Hide" : "Show"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
