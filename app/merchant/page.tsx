"use client";

import { useCallback, useEffect, useState } from "react";
import { PortalShell } from "@/components/portals/portal-shell";
import { RegisterForm } from "@/components/portals/register-form";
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
  const [vendor, setVendor] = useState<{
    id: string;
    businessName: string;
    services: string[];
    products?: Product[];
  } | null>(null);
  const [demand, setDemand] = useState<
    Array<{ id: string; type: string; total: number; status: string }>
  >([]);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Grocery");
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

  if (!signedIn) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <h1 className="mb-2 text-3xl font-bold">Merchant onboarding</h1>
        <p className="mb-6 text-gray-400">
          Independent merchant app: list products and serve local demand.
        </p>
        <RegisterForm role="VENDOR" redirectTo="/merchant" />
      </div>
    );
  }

  return (
    <PortalShell title="Merchant" accent="#fbbf24" nav={nav}>
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-bold">
            {vendor?.businessName || "Your store"}
          </h1>
          <p className="mt-1 text-gray-400">
            Services: {(vendor?.services || []).join(", ") || "—"}
          </p>
        </div>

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
              <input
                className="input-field"
                placeholder="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <Button type="submit" disabled={busy} className="w-full">
                Add to catalogue
              </Button>
            </form>
          </div>

          <div>
            <h2 className="mb-3 text-lg font-semibold">Marketplace demand</h2>
            <p className="mb-3 text-xs text-gray-500">
              Recent grocery/delivery bookings across nowww (read-only signal).
            </p>
            <ul className="space-y-2">
              {demand.length === 0 && (
                <li className="text-sm text-gray-500">No recent demand yet.</li>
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
            <div className="card-surface p-8 text-center text-gray-500">
              No products yet. Add your first item above.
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
                    <p className="text-xs text-gray-500">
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
