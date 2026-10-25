"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/store";

type Balance = { owedCents: number; unsettledCents: number; inFlightCents: number; readyCents: number; paidCents: number; currency: string };
type Payout = { amountCents: number; currency: string; status: "PENDING" | "RECORDED" | "REVERSED"; paidAt: string; reference: string };

const rand = (cents: number) => `R ${(cents / 100).toFixed(2)}`;
const STATUS: Record<Payout["status"], string> = { PENDING: "On its way", RECORDED: "Paid", REVERSED: "Did not arrive — reversed" };

/** The store's own payout figures (app/api/vendors/payouts). Read-only. */
export function MerchantPayouts() {
  const [data, setData] = useState<{ balance: Balance; recent: Payout[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => apiFetch("/api/vendors/payouts")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((body) => { if (active) { setData(body); setError(false); } })
      .catch(() => { if (active) setError(true); });
    void load();
    const t = setInterval(load, 60000);
    return () => { active = false; clearInterval(t); };
  }, []);

  return (
    <section className="card-surface p-5" aria-label="Your payouts">
      <h2 className="text-lg font-semibold">Your payouts</h2>
      {error && !data && <p className="mt-2 text-sm text-muted" role="alert">Payouts could not be loaded just now.</p>}
      {data && (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-muted">Ready to pay you</dt><dd className="text-lg font-semibold text-primary">{rand(Math.max(0, data.balance.readyCents))}</dd></div>
            <div><dt className="text-muted">Held pending release</dt><dd className="text-lg font-semibold">{rand(data.balance.unsettledCents)}</dd></div>
            <div><dt className="text-muted">On its way to your bank</dt><dd className="text-lg font-semibold">{rand(data.balance.inFlightCents)}</dd></div>
            <div><dt className="text-muted">Paid to you so far</dt><dd className="text-lg font-semibold">{rand(data.balance.paidCents)}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-muted">For your goods on completed orders, from NOWWW&apos;s own books. Funds may be held while an order is in progress, a refund is unresolved, or an onchain USDC payment still requires separately approved ZAR treasury funding. Held balances are not available for payout.</p>
          {data.recent.length > 0 && (
            <ul className="mt-3 divide-y divide-border text-sm">
              {data.recent.map((p) => (
                <li key={p.reference} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{new Date(p.paidAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })} · <span className="text-muted">ref {p.reference}</span></span>
                  <span><strong>{rand(p.amountCents)}</strong> <span className="text-muted">· {STATUS[p.status]}</span></span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
