"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Unconfirmed = { id: string; name: string; price: number };

/**
 * Confirm checked prices in one go (app/api/vendors/products/confirm).
 *
 * Every price is listed with its name, ticked, so the owner reads each one
 * before confirming; anything wrong is unticked and fixed with Edit instead.
 */
export function ConfirmPrices({ products, onDone }: { products: Unconfirmed[]; onDone: () => void | Promise<void> }) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (!products.length) return null;
  const chosen = products.filter((p) => !skipped.has(p.id));

  function toggle(id: string) {
    setSkipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function confirm() {
    setBusy(true); setMessage(null);
    try {
      const res = await apiFetch("/api/vendors/products/confirm", { method: "POST", body: JSON.stringify({ ids: chosen.map((p) => p.id) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Prices could not be confirmed");
      setMessage({ ok: true, text: `${data.confirmed} ${data.confirmed === 1 ? "price" : "prices"} confirmed. Those products are shown to customers.` });
      setSkipped(new Set());
      await onDone();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Prices could not be confirmed" });
    } finally { setBusy(false); }
  }

  return (
    <section className="card-surface p-5" aria-label="Confirm your prices">
      <h2 className="text-lg font-semibold">Confirm your prices</h2>
      <p className="mt-2 text-sm text-muted">
        These prices were entered for you and have not been confirmed by your store, so customers cannot order them yet.
        Check each one. Untick any that is wrong and fix it with Edit below.
      </p>
      <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
        {products.map((p) => (
          <li key={p.id}>
            <label className="flex items-center justify-between gap-3 py-1">
              <span className="flex items-center gap-2">
                <input type="checkbox" checked={!skipped.has(p.id)} onChange={() => toggle(p.id)} disabled={busy} />
                {p.name}
              </span>
              <span className="font-semibold">R {p.price.toFixed(2)}</span>
            </label>
          </li>
        ))}
      </ul>
      <Button className="mt-3" disabled={busy || !chosen.length} onClick={() => void confirm()}>
        {busy ? "Confirming…" : `These ${chosen.length} ${chosen.length === 1 ? "price is" : "prices are"} right — confirm and show`}
      </Button>
      {message && <p className={"mt-2 text-sm " + (message.ok ? "text-primary" : "text-danger")} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}
