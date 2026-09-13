"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search, Store, ShoppingBag, Plus, Minus, ArrowUpRight, ArrowRight, RefreshCw, MapPin, X, Crosshair } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import { aisleOf, presentAisles } from "@/lib/aisles";
import { MerchantLogo } from "@/components/marketplace/merchant-logo";
import { AddressSearch } from "@/components/map/address-search";
import { LocateError, locateDevice, locateMessage } from "@/lib/geolocate";
import type { DeliveryPoint } from "@/lib/store";
type Product = { id: string; name: string; price: number; category: string; servedHot?: boolean; priceConfirmed?: boolean; description?: string | null; imageUrl?: string | null; aisle?: string | null };
type Merchant = { id: string; businessName: string; city?: string; services: string[]; products: Product[]; productCount: number; proposalOnly?: boolean; featured?: boolean; logoUrl?: string | null; logoOnDark?: boolean; distanceKm?: number | null };
const categories = [{ key: "", label: "Everything" }, { key: "GROCERY", label: "Food & groceries" }, { key: "BEAUTY", label: "Beauty & care" }, { key: "FASHION", label: "Fashion" }, { key: "DELIVERY", label: "Parcels & retail" }, { key: "PHARMACY", label: "Pharmacy" }, { key: "LIQUOR", label: "Liquor · 18+" }];
export function CartSummary({ reviewLink = true }: { reviewLink?: boolean }) {
  const cart = useSession((s) => s.cart);
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  function quantity(id: string, change: number) { useSession.setState((state) => ({ cart: state.cart.map((item) => item.id === id ? { ...item, qty: item.qty + change } : item).filter((item) => item.qty > 0) })); }
  return <aside className="cart-panel" aria-label="Your cart"><div className="flex items-center justify-between"><h2>Your basket</h2><ShoppingBag size={19} className="text-muted" /></div>{cart.length ? <>{cart.map((item) => <div className="cart-line" key={item.id}><strong>{item.name}</strong>{item.vendor && <small className="text-muted">{item.vendor}</small>}<footer><div className="quantity-controls"><button aria-label={`Remove one ${item.name}`} onClick={() => quantity(item.id, -1)}><Minus size={13} /></button><span>{item.qty}</span><button aria-label={`Add one ${item.name}`} onClick={() => quantity(item.id, 1)}><Plus size={13} /></button></div><span>{formatZar(item.price * item.qty)}</span></footer></div>)}<div className="cart-total"><span>Item subtotal</span><strong>{formatZar(total)}</strong></div><p>Delivery and any service fees are shown separately at review.</p>{reviewLink && <Link className="action-primary w-full" href="/order?type=GROCERY">Review request <ArrowRight size={15} /></Link>}</> : <><div className="empty-cart-mark"><ShoppingBag size={30} strokeWidth={1.2} /></div><p>A little space for what you need.<br />Add items from a merchant to get started.</p></>}<p className="text-xs mt-5">Prices and availability can change. Review before placing your request.</p></aside>;
}
/**
 * Where should we deliver?
 *
 * Listings show only the stores that can deliver to this point, so it is asked
 * first and in plain words. The device can answer with one press; anyone who
 * declines can type an address, or browse every store without one - nobody is
 * locked out of the marketplace for keeping their location to themselves.
 */
function DeliveryLocation({ place, onPick, onBrowseAll }: { place: DeliveryPoint | null; onPick: (next: DeliveryPoint) => void; onBrowseAll?: () => void }) {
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
    <p>We&rsquo;ll show the stores that can deliver to you.</p>
    <button type="button" className="action-primary" onClick={() => void fromDevice()} disabled={locating}><Crosshair size={17} aria-hidden /> {locating ? "Finding you…" : "Use my location"}</button>
    {note && <p role="status" className="delivery-location-note">{note}</p>}
    <div className="delivery-location-manual">
      <AddressSearch label="Or enter an address" allowCurrentLocation={false} value={address} onChange={setAddress} onSelect={(p) => onPick({ lat: p.lat, lng: p.lng, label: p.address })} placeholder="Street, suburb or town" />
    </div>
    {onBrowseAll && <button type="button" className="text-link" onClick={onBrowseAll}>Browse all stores instead</button>}
  </section>;
}

export function Catalogue({ initialCategory = "", merchantId }: { initialCategory?: string; merchantId?: string }) {
  const [category, setCategory] = useState(initialCategory);
  const [query, setQuery] = useState("");
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [detail, setDetail] = useState<{ product: Product; merchant: Merchant } | null>(null);
  const [added, setAdded] = useState("");
  const addToCart = useSession((s) => s.addToCart);
  const place = useSession((s) => s.location);
  const setProfile = useSession((s) => s.setProfile);
  const [browseAll, setBrowseAll] = useState(false);
  const [changingPlace, setChangingPlace] = useState(false);
  function pickPlace(next: DeliveryPoint) { setLoading(true); setError(""); setChangingPlace(false); setBrowseAll(false); setProfile({ location: next }); }
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/vendors/catalog?take=60${category ? `&service=${encodeURIComponent(category)}` : ""}${place && !browseAll ? `&lat=${place.lat}&lng=${place.lng}` : ""}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("Catalogue unavailable"); return res.json(); })
      .then((data) => { setMerchants(Array.isArray(data.merchants) ? data.merchants : []); setError(""); })
      .catch((err) => { if (err.name !== "AbortError") setError("We couldn’t load the marketplace. Please try again in a moment."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [category, attempt, place, browseAll]);
  const results = useMemo(() => merchants.filter((m) => (!merchantId || m.id === merchantId) && (!category || m.services.includes(category))).map((m) => ({ ...m, products: m.products.filter((p) => !/cannabis/i.test(`${p.name} ${p.category}`)) })).filter((m) => !/cannabis/i.test(m.businessName) && (!query || `${m.businessName} ${m.city} ${m.products.map((p) => p.name).join(" ")}`.toLowerCase().includes(query.toLowerCase()))), [merchants, category, query, merchantId]);
  function add(product: Product, merchant: Merchant) { addToCart({ id: product.id, name: product.name, price: product.price, vendor: merchant.businessName }); setAdded(`${product.name} added to your basket`); }
  function changeCategory(value: string) { setLoading(true); setError(""); setCategory(value); }
  const title = merchantId ? results[0]?.businessName || "Merchant catalogue" : initialCategory ? categories.find((c) => c.key === initialCategory)?.label || "Explore" : "Find your next good thing.";
  return <AppShell><main id="main-content" className="container-app pb-12"><div className="page-intro"><span className="eyebrow">THE NOWWW MARKETPLACE</span><h1>{title}</h1><p>Discover listed merchants. Choose the things that fit your day.</p></div><div className="page-toolbar"><label className="search-field"><Search size={17} /><span className="sr-only">Search merchants and products</span><input className="input-field" placeholder="Search merchants, products or cities" value={query} onChange={(e) => setQuery(e.target.value)} /></label><Link href="/agent" className="text-link"><span className="text-primary">Need a hand?</span> Ask Noah <ArrowUpRight size={16} /></Link></div>{!merchantId && <nav className="category-tabs" aria-label="Product categories">{categories.map((c) => <button key={c.key} aria-pressed={category === c.key} onClick={() => changeCategory(c.key)}>{c.label}</button>)}</nav>}
    <div className="catalogue-layout"><div>{place && !browseAll && !changingPlace && <div className="location-bar"><MapPin size={16} aria-hidden /><span>Delivering to <strong>{place.label}</strong></span><button type="button" className="text-link" onClick={() => setChangingPlace(true)}>Change</button></div>}{browseAll && !changingPlace && <div className="location-bar"><MapPin size={16} aria-hidden /><span>Showing every store, wherever it delivers.</span><button type="button" className="text-link" onClick={() => { setLoading(true); setBrowseAll(false); }}>Show stores near me</button></div>}{(!place && !browseAll) || changingPlace ? <DeliveryLocation place={place} onPick={pickPlace} onBrowseAll={changingPlace ? undefined : () => { setLoading(true); setBrowseAll(true); }} /> : loading ? <div className="empty-panel" role="status"><RefreshCw className="animate-spin" size={24} /><h2>Finding the possibilities…</h2><p>Loading merchant catalogues.</p></div> : error ? <div className="empty-panel" role="alert"><Store size={34} /><h2>A moment, please.</h2><p>{error}</p><button className="action-secondary" onClick={() => { setLoading(true); setAttempt(attempt + 1); }}><RefreshCw size={15} /> Try again</button></div> : !results.length ? <div className="empty-panel"><Store size={38} strokeWidth={1.3} /><h2>{query ? "Nothing matches just yet." : place && !browseAll ? "Nothing delivers to " + place.label + " yet." : "Something good starts here."}</h2><p>{query ? "Try a different product, merchant or city." : place && !browseAll ? "We only show stores that can deliver to you. Try another address, or browse every store." : "No merchants are listed in this selection yet. Explore another category or join as a merchant."}</p>{!query && place && !browseAll && <button type="button" className="action-secondary" onClick={() => setChangingPlace(true)}>Change address</button>}{query ? <button className="action-secondary" onClick={() => setQuery("")}>Clear search</button> : <Link className="action-secondary" href="/onboard/merchant">List your business <ArrowUpRight size={16} /></Link>}</div> : <div className="merchant-list">{results.map((merchant) => <article className="merchant-panel" key={merchant.id}><header><MerchantLogo name={merchant.businessName} logoUrl={merchant.logoUrl} onDark={merchant.logoOnDark} /><div className="flex-1"><h2><Link href={`/merchants/${merchant.id}`}>{merchant.businessName}</Link>{merchant.featured && <span className="featured-tag">Featured</span>}</h2><p><MapPin size={11} className="inline mr-1" />{merchant.city || "Location to be confirmed"}{typeof merchant.distanceKm === "number" && <> · {merchant.distanceKm} km away</>}</p></div></header>{merchant.proposalOnly && <p role="note" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm mb-3"><strong>Proposal storefront for 12 month pilot.</strong></p>}{(() => { const visible = merchant.products.filter((p) => !query || merchant.businessName.toLowerCase().includes(query.toLowerCase()) || p.name.toLowerCase().includes(query.toLowerCase()) || merchant.city?.toLowerCase().includes(query.toLowerCase())); if (!visible.length) return <p className="text-muted text-sm py-4">No available products listed yet.</p>; const row = (product: Product) => <div className="product-row" key={product.id}>{product.imageUrl && /* eslint-disable-next-line @next/next/no-img-element -- next/image would proxy and cache the merchant's imagery onto our infrastructure; referencing it leaves it under their control */ <img src={product.imageUrl} alt="" aria-hidden loading="lazy" className="product-thumb" />}<div><button className="product-name-button" onClick={() => setDetail({ product, merchant })}>{product.name}</button><p>{product.description || product.category}{product.servedHot && <span className="text-warning"> · Served hot</span>}</p></div><span className="text-sm whitespace-nowrap">{formatZar(product.price)}{product.priceConfirmed === false && <small className="block text-muted">indicative</small>}</span><button aria-label={`Add ${product.name} to basket`} onClick={() => add(product, merchant)}><Plus size={18} /></button></div>; /* Grouped by aisle so a long menu reads like a shop rather than a list. */ return presentAisles(visible.map((p) => p.aisle)).map((aisle) => <section key={aisle}><h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{aisle}</h3>{visible.filter((p) => aisleOf(p.aisle) === aisle).map(row)}</section>); })()}{merchant.productCount > merchant.products.length && <p className="text-xs text-muted mt-3">Showing the available catalogue selection.</p>}</article>)}</div>}</div><CartSummary /></div><p role="status" className="sr-only">{added}</p>
    {detail && <ProductDetail detail={detail} onClose={() => setDetail(null)} onAdd={() => { add(detail.product, detail.merchant); setDetail(null); }} />}
    </main></AppShell>;
}
function ProductDetail({ detail, onClose, onAdd }: { detail: { product: Product; merchant: Merchant }; onClose: () => void; onAdd: () => void }) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { dialog?.showModal(); return () => dialog?.close(); }, [dialog]);
  return <dialog ref={setDialog} className="product-dialog" onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div><header className="flex justify-between items-center"><span className="eyebrow">{detail.merchant.businessName}</span><button className="icon-button" aria-label="Close product details" onClick={onClose} autoFocus><X size={20} /></button></header><ShoppingBag size={48} strokeWidth={1.2} className="text-primary my-6" /><h2 className="type-title">{detail.product.name}</h2><p className="text-muted my-3">{detail.product.category}</p><p className="text-2xl mb-6">{formatZar(detail.product.price)}</p><p className="text-sm text-muted mb-6">Listed by this merchant. Availability and fulfilment details must be confirmed before ordering.</p><button className="action-primary w-full" onClick={onAdd}><Plus size={17} /> Add to basket</button></div></dialog>;
}
