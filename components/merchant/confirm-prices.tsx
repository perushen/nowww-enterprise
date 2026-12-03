"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Unconfirmed = { id: string; name: string; price: number };

/**
 * Confirm checked prices in one go (app/api/vendors/products/confirm).
 *
 * A selection is valid only for the displayed product and amount.
 */
export function ConfirmPrices({ products, onDone }: { products: Unconfirmed[]; onDone: () => void | Promise<void> }) {
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (!products.length) return message?.ok ? <p className="text-sm text-primary" role="status">{message.text}</p> : null;
  const chosen = products.filter((p) => selected.get(p.id) === p.price);

  function toggle({ id, price }: Unconfirmed) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.get(id) === price) next.delete(id); else next.set(id, price);
      return next;
    });
  }

  async function confirm() {
    if (busy || !chosen.length) return;
    setBusy(true); setMessage(null);
    try {
      const res = await apiFetch("/api/vendors/products/confirm", { method: "POST", body: JSON.stringify({ items: chosen.map(({ id, price }) => ({ id, price })) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Prices could not be confirmed");
      setMessage({ ok: true, text: data.confirmed === chosen.length ? `${data.confirmed} ${data.confirmed === 1 ? "price" : "prices"} confirmed.` : `${data.confirmed} of ${chosen.length} prices confirmed. Review the updated catalogue.` });
      setSelected(new Map());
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
        Select each price you have checked against your shelf. Use Edit below to correct a price.
      </p>
      <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
        {products.map((p) => (
          <li key={p.id}>
            <label className="flex items-center justify-between gap-3 py-1">
              <span className="flex items-center gap-2">
                <input type="checkbox" checked={selected.get(p.id) === p.price} onChange={() => toggle(p)} disabled={busy} />
                {p.name}
              </span>
              <span className="font-semibold">R {p.price.toFixed(2)}</span>
            </label>
          </li>
        ))}
      </ul>
      <Button className="mt-3" disabled={busy || !chosen.length} onClick={() => void confirm()}>
        {busy ? "Confirming…" : chosen.length ? `Confirm ${chosen.length} ${chosen.length === 1 ? "price" : "prices"}` : "Select prices to confirm"}
      </Button>
      {message && <p className={"mt-2 text-sm " + (message.ok ? "text-primary" : "text-danger")} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}
