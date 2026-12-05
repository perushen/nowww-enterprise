"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ShoppingBag } from "lucide-react";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";

const noSubscription = () => () => {};
const onClient = () => true;
const onServer = () => false;

/** Keeps the existing merchant basket and any rejected-add feedback visible. */
export function BasketBar() {
  const hydrated = useSyncExternalStore(noSubscription, onClient, onServer);
  const cart = useSession((s) => s.cart);
  const notice = useSession((s) => s.cartNotice);
  const count = cart.reduce((n, item) => n + item.qty, 0);
  if (!hydrated || (!count && !notice)) return null;
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  return (
    <aside className="basket-bar" aria-label="Your basket">
      <ShoppingBag size={19} aria-hidden />
      <div>
        {count > 0 && <span><strong>{count} {count === 1 ? "item" : "items"}</strong> · {formatZar(total)}</span>}
        {notice && <p role="status">{notice}</p>}
      </div>
      {count > 0 && <Link className="action-primary" href="/order">Review basket</Link>}
    </aside>
  );
}
