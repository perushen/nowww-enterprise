"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ShoppingBag } from "lucide-react";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";

const noSubscription = () => () => {};
const onClient = () => true;
const onServer = () => false;

/**
 * The basket, one press away while browsing. Explore spans many stores, so the
 * full basket panel would crowd every page; this stays out of the way until
 * something is in it.
 */
export function BasketBar() {
  const hydrated = useSyncExternalStore(noSubscription, onClient, onServer);
  const cart = useSession((s) => s.cart);
  const count = cart.reduce((n, item) => n + item.qty, 0);
  if (!hydrated || !count) return null;
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  return (
    <aside className="basket-bar" aria-label="Your basket">
      <ShoppingBag size={19} aria-hidden />
      <span><strong>{count} {count === 1 ? "item" : "items"}</strong> · {formatZar(total)}</span>
      <Link className="action-primary" href="/order?type=GROCERY">Review basket</Link>
    </aside>
  );
}
