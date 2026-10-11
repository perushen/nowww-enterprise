"use client";
import { useState } from "react";
import Link from "next/link";
import { ShoppingBag, Plus, Minus, ArrowRight, Crosshair } from "lucide-react";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import { AddressSearch } from "@/components/map/address-search";
import { LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import type { DeliveryPoint } from "@/lib/store";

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
      <button type="button" className="text-link" onClick={() => clearCart()}>Clear basket</button>
    </> : <><div className="empty-cart-mark"><ShoppingBag size={30} strokeWidth={1.2} /></div><p>A little space for what you need.<br />Add items from a merchant to get started.</p></>}
    <p className="text-xs mt-5">Prices and availability can change. Review before placing your request.</p>
  </aside>;
}

/**
 * Where should we deliver?
 *
 * Listings estimate which stores are within delivery range, so the address is asked
 * first and in plain words. The device can answer with one press; anyone who
 * declines can type an address, or browse every store without one - nobody is
 * locked out of the marketplace for keeping their location to themselves.
 */
export function DeliveryLocation({ place, onPick, onBrowseAll, onCancel }: { place: DeliveryPoint | null; onPick: (next: DeliveryPoint) => void; onBrowseAll?: () => void; onCancel?: () => void }) {
  const [address, setAddress] = useState(place?.label ?? "");
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");
  async function fromDevice() {
    setLocating(true);
    setNote("");
    try {
      const found = await locateDevice();
      onPick({ lat: found.lat, lng: found.lng, label: found.area || found.address });
    } catch (e) {
      setNote(e instanceof LocateError ? e.message : locateMessage("unavailable"));
    } finally {
      setLocating(false);
    }
  }
  return <section className="delivery-location surface-panel" aria-labelledby="delivery-location-title">
    <h2 id="delivery-location-title">Where should we deliver?</h2>
    <p>See stores within estimated delivery range. Delivery availability is checked when you review your order.</p>
    <button type="button" className="action-primary" onClick={() => void fromDevice()} disabled={locating}><Crosshair size={17} aria-hidden /> {locating ? "Finding you…" : "Use my location"}</button>
    {note && <p role="status" className="delivery-location-note">{note}</p>}
    <div className="delivery-location-manual">
      <AddressSearch label="Or enter an address" allowCurrentLocation={false} value={address} onChange={setAddress} onSelect={(p) => onPick({ lat: p.lat, lng: p.lng, label: p.address })} placeholder="Street, suburb or town" />
    </div>
    {onBrowseAll && <button type="button" className="text-link" onClick={onBrowseAll}>Browse all stores instead</button>}
    {onCancel && place && <button type="button" className="text-link" onClick={onCancel}>Keep this address: {place.label}</button>}
  </section>;
}
