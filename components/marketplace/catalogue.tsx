"use client";
import Link from "next/link";
import { ShoppingBag, Plus, Minus, ArrowRight } from "lucide-react";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";

export function CartSummary({ reviewLink = true, href = "/order" }: { reviewLink?: boolean; href?: string }) {
  const cart = useSession((s) => s.cart);
  const notice = useSession((s) => s.cartNotice);
  const clearCart = useSession((s) => s.clearCart);
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  function quantity(id: string, change: number) {
    const state = useSession.getState();
    const item = state.cart.find((line) => line.id === id);
    if (!item) return;
    if (change > 0) { state.addToCart({ ...item, qty: change }); return; }
    useSession.setState({ cartNotice: "", cart: state.cart.map((line) => line.id === id ? { ...line, qty: line.qty + change } : line).filter((line) => line.qty > 0) });
  }
  return <aside className="cart-panel" aria-label="Your cart">
    <div className="flex items-center justify-between"><h2>Your basket</h2><ShoppingBag size={19} className="text-muted" /></div>
    {notice && <p role="status">{notice}</p>}
    {cart.length ? <>
      {cart.map((item) => <div className="cart-line" key={item.id}>
        <strong>{item.name}</strong>{item.vendor && <small className="text-muted">{item.vendor}</small>}
        <footer><div className="quantity-controls">
          <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => quantity(item.id, -1)}><Minus size={13} /></button>
          <span>{item.qty}</span>
          <button type="button" disabled={item.qty >= 20} aria-label={`Add one ${item.name}`} onClick={() => quantity(item.id, 1)}><Plus size={13} /></button>
        </div><span>{formatZar(item.price * item.qty)}</span></footer>
      </div>)}
      <div className="cart-total"><span>Item subtotal</span><strong>{formatZar(total)}</strong></div>
      <p>One merchant per order. Delivery and any service fees are shown separately at review.</p>
      {reviewLink && <Link className="action-primary w-full" href={href}>Review request <ArrowRight size={15} /></Link>}
      <button type="button" className="text-link" onClick={clearCart}>Clear basket</button>
    </> : <><div className="empty-cart-mark"><ShoppingBag size={30} strokeWidth={1.2} /></div><p>A little space for what you need.<br />Add items from a merchant to get started.</p></>}
    <p className="text-xs mt-5">Prices and availability can change. Review before placing your request.</p>
  </aside>;
}
