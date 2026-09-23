"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { apiFetch, useSession } from "@/lib/store";
import { customerOrderLine, isOpenOrder, type CustomerOrder } from "@/lib/customer-order-status";

type Listed = CustomerOrder & { createdAt: string };

/**
 * The order a returning customer came back for, before anything else.
 *
 * Only an answer scoped to this customer is shown: in local demo mode the
 * same endpoint returns every order to an operator view, and none of that
 * belongs on a home page. Only the reference and a sentence are shown -- the
 * list carries the handover code, and a home page is no place for it.
 */
export function ActiveOrder() {
  const userId = useSession((s) => s.userId);
  const [orders, setOrders] = useState<Listed[]>([]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch("/api/bookings?take=10", { cache: "no-store" });
        const data = await res.json();
        if (!active || !res.ok || data.scope !== "self" || !Array.isArray(data.bookings)) return;
        setOrders((data.bookings as Listed[]).filter(isOpenOrder)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      } catch {
        // A home page without this line is still a home page.
      }
    })();
    return () => { active = false; };
  }, [userId]);

  const latest = userId ? orders[0] : undefined;
  if (!latest) return null;
  return (
    <section aria-label="Your order in progress" className="card-surface mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0">
        <p className="text-xs text-muted">Your order · Ref {latest.id.slice(-6).toUpperCase()}</p>
        <p className="font-medium">{customerOrderLine(latest)}</p>
        {orders.length > 1 && (
          <Link prefetch={false} href="/orders" className="text-xs underline">
            {orders.length - 1} more in progress
          </Link>
        )}
      </div>
      <Link prefetch={false} href={`/track/${latest.id}`} className="action-primary">
        Track this order <ArrowRight size={16} />
      </Link>
    </section>
  );
}
