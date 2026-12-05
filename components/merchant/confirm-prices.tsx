"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Unconfirmed = { id: string; name: string; price: number; stockCount?: number | null };
const validCount = (input: string | undefined) => /^(?:0|[1-9]\d{0,4})$/.test(input ?? "") && Number(input) <= 10000;

/**
 * Confirm checked prices in one go (app/api/vendors/products/confirm).
 *
 * A selection is valid only for the displayed product and amount.
 */
export function ConfirmPrices({ products, countedStockReady, onDone }: { products: Unconfirmed[]; countedStockReady?: boolean; onDone: () => void | Promise<void> }) {
  const counted = typeof countedStockReady === "boolean";
  const [counts, setCounts] = useState<Record<string,string>>({});
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (!products.length) return message?.ok ? <p className="text-sm text-primary" role="status">{message.text}</p> : null;
  const snapshot = (p: Unconfirmed) => JSON.stringify([p.name,p.price,p.stockCount]);
  const chosen = products.filter((p) => selected.get(p.id) === snapshot(p));
  const canConfirm = !!chosen.length && (!counted || (countedStockReady && chosen.every(p => p.stockCount !== undefined && validCount(counts[p.id]))));

  function toggle(p: Unconfirmed) {
    const id = p.id, key = snapshot(p);
    setCounts(previous => ({...previous,[id]:""}));
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.get(id) === key) next.delete(id); else next.set(id, key);
      return next;
    });
  }

  async function confirm() {
    if (busy || !canConfirm) return;
    setBusy(true); setMessage(null);
    try {
      const res = await apiFetch("/api/vendors/products/confirm", { method: "POST", body: JSON.stringify({ stockVerified: true, items: chosen.map(({ id, name, price, stockCount }) => ({ id, name, price, ...(counted ? { stockCount: Number(counts[id]), expectedStock: stockCount } : {}) })) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Prices could not be confirmed");
      setMessage({ ok: true, text: data.confirmed === chosen.length ? `${data.confirmed} ${data.confirmed === 1 ? "price" : "prices"} confirmed.` : `${data.confirmed} of ${chosen.length} prices confirmed. Review the updated catalogue.` });
      setSelected(new Map());
      setCounts({});
      await onDone();
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Prices could not be confirmed" });
    } finally { setBusy(false); }
  }

  return (
    <section id="merchant-shelf-counts" className="card-surface p-5" aria-label="Confirm shelf prices and stock">
      <h2 className="text-lg font-semibold">Confirm shelf prices and stock</h2>
      <p className="mt-2 text-sm text-muted">
        {counted ? "Select each item, check its shelf price and enter the current count. Zero marks it sold out. Include items set aside for orders not yet handed over. A new count replaces the previous count." : "New, imported or repriced products stay hidden. Select only products that are in stock at the displayed shelf price. Confirming makes those products available."}
      </p>
      {countedStockReady === false && <p className="mt-2 text-sm text-danger" role="alert">Current shelf counts could not be loaded. Refresh before changing stock.</p>}
      <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
        {products.map((p) => (
          <li key={p.id}>
            <label className="flex items-center justify-between gap-3 py-1">
              <span className="flex items-center gap-2">
                <input type="checkbox" checked={selected.get(p.id) === snapshot(p)} onChange={() => toggle(p)} disabled={busy || countedStockReady === false} />
                {p.name}
              </span>
              <span className="font-semibold">R {p.price.toFixed(2)}{counted && <small className="block text-muted">{p.stockCount ?? "Not counted"}{typeof p.stockCount === "number" ? " in stock" : ""}</small>}</span>
            </label>
            {counted && selected.get(p.id) === snapshot(p) &&
              <label className="mb-2 flex items-center gap-2 text-sm">
                Current stock for {p.name}
                <input className="input-field min-h-11 w-24" type="number" min={0} max={10000} step={1} inputMode="numeric"
                  value={counts[p.id] ?? ""} disabled={busy || !countedStockReady}
                  onChange={event => { const value=event.target.value;setCounts(previous => ({...previous,[p.id]:value})); }} />
              </label>}
          </li>
        ))}
      </ul>
      <Button className="mt-3" disabled={busy || !canConfirm} onClick={() => void confirm()}>
        {busy ? "Confirming…" : chosen.length ? `Confirm price and stock for ${chosen.length}` : "Select products to confirm"}
      </Button>
      {message && <p className={"mt-2 text-sm " + (message.ok ? "text-primary" : "text-danger")} role={message.ok ? "status" : "alert"}>{message.text}</p>}
    </section>
  );
}
