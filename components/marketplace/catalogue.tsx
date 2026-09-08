"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search, Store, ShoppingBag, Plus, Minus, ArrowUpRight, ArrowRight, RefreshCw, MapPin, X, Info } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
type Product = { id: string; name: string; price: number; category: string };
type Merchant = { id: string; businessName: string; city?: string; services: string[]; products: Product[]; productCount: number };
const categories = [{ key: "", label: "Everything" }, { key: "GROCERY", label: "Food & groceries" }, { key: "BEAUTY", label: "Beauty & care" }, { key: "FASHION", label: "Fashion" }, { key: "DELIVERY", label: "Parcels & retail" }, { key: "PHARMACY", label: "Pharmacy" }, { key: "LIQUOR", label: "Liquor · 18+" }];
export function CartSummary({ reviewLink = true }: { reviewLink?: boolean }) {
  const cart = useSession((s) => s.cart);
  const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  function quantity(id: string, change: number) { useSession.setState((state) => ({ cart: state.cart.map((item) => item.id === id ? { ...item, qty: item.qty + change } : item).filter((item) => item.qty > 0) })); }
  return <aside className="cart-panel" aria-label="Your cart"><div className="flex items-center justify-between"><h2>Your basket</h2><ShoppingBag size={19} className="text-muted" /></div>{cart.length ? <>{cart.map((item) => <div className="cart-line" key={item.id}><strong>{item.name}</strong>{item.vendor && <small className="text-muted">{item.vendor}</small>}<footer><div className="quantity-controls"><button aria-label={`Remove one ${item.name}`} onClick={() => quantity(item.id, -1)}><Minus size={13} /></button><span>{item.qty}</span><button aria-label={`Add one ${item.name}`} onClick={() => quantity(item.id, 1)}><Plus size={13} /></button></div><span>{formatZar(item.price * item.qty)}</span></footer></div>)}<div className="cart-total"><span>Item subtotal</span><strong>{formatZar(total)}</strong></div><p>Delivery and any service fees are shown separately at review.</p>{reviewLink && <Link className="action-primary w-full" href="/order?type=GROCERY">Review request <ArrowRight size={15} /></Link>}</> : <><div className="empty-cart-mark"><ShoppingBag size={30} strokeWidth={1.2} /></div><p>A little space for what you need.<br />Add items from a merchant to get started.</p></>}<p className="text-xs mt-5">Prices and availability can change. Review before placing your request.</p></aside>;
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
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/vendors/catalog?take=60${category ? `&service=${encodeURIComponent(category)}` : ""}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("Catalogue unavailable"); return res.json(); })
      .then((data) => { setMerchants(Array.isArray(data.merchants) ? data.merchants : []); setError(""); })
      .catch((err) => { if (err.name !== "AbortError") setError("We couldn’t load the marketplace. Please try again in a moment."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [category, attempt]);
  const results = useMemo(() => merchants.filter((m) => (!merchantId || m.id === merchantId) && (!category || m.services.includes(category))).map((m) => ({ ...m, products: m.products.filter((p) => !/cannabis/i.test(`${p.name} ${p.category}`)) })).filter((m) => !/cannabis/i.test(m.businessName) && (!query || `${m.businessName} ${m.city} ${m.products.map((p) => p.name).join(" ")}`.toLowerCase().includes(query.toLowerCase()))), [merchants, category, query, merchantId]);
  function add(product: Product, merchant: Merchant) { addToCart({ id: product.id, name: product.name, price: product.price, vendor: merchant.businessName }); setAdded(`${product.name} added to your basket`); }
  function changeCategory(value: string) { setLoading(true); setError(""); setCategory(value); }
  const title = merchantId ? results[0]?.businessName || "Merchant catalogue" : initialCategory ? categories.find((c) => c.key === initialCategory)?.label || "Explore" : "Find your next good thing.";
  return <AppShell><main id="main-content" className="container-app pb-12"><div className="page-intro"><span className="eyebrow">THE NOWWW MARKETPLACE</span><h1>{title}</h1><p>Discover listed merchants. Choose the things that fit your day.</p></div><div className="page-toolbar"><label className="search-field"><Search size={17} /><span className="sr-only">Search merchants and products</span><input className="input-field" placeholder="Search merchants, products or cities" value={query} onChange={(e) => setQuery(e.target.value)} /></label><Link href="/agent" className="text-link"><span className="text-primary">Need a hand?</span> Ask Noah <ArrowUpRight size={16} /></Link></div>{!merchantId && <nav className="category-tabs" aria-label="Product categories">{categories.map((c) => <button key={c.key} aria-pressed={category === c.key} onClick={() => changeCategory(c.key)}>{c.label}</button>)}</nav>}
    <div className="catalogue-layout"><div><div className="status-note"><Info size={17} /><span>Listings are not a guarantee of delivery coverage. Confirm availability for your location before ordering.</span></div>{loading ? <div className="empty-panel" role="status"><RefreshCw className="animate-spin" size={24} /><h2>Finding the possibilities…</h2><p>Loading merchant catalogues.</p></div> : error ? <div className="empty-panel" role="alert"><Store size={34} /><h2>A moment, please.</h2><p>{error}</p><button className="action-secondary" onClick={() => { setLoading(true); setAttempt(attempt + 1); }}><RefreshCw size={15} /> Try again</button></div> : !results.length ? <div className="empty-panel"><Store size={38} strokeWidth={1.3} /><h2>{query ? "Nothing matches just yet." : "Something good starts here."}</h2><p>{query ? "Try a different product, merchant or city." : "No merchants are listed in this selection yet. Explore another category or join as a merchant."}</p>{query ? <button className="action-secondary" onClick={() => setQuery("")}>Clear search</button> : <Link className="action-secondary" href="/onboard/merchant">List your business <ArrowUpRight size={16} /></Link>}</div> : <div className="merchant-list">{results.map((merchant) => <article className="merchant-panel" key={merchant.id}><header><span className="idea-icon"><Store size={23} strokeWidth={1.4} /></span><div className="flex-1"><h2><Link href={`/merchants/${merchant.id}`}>{merchant.businessName}</Link></h2><p><MapPin size={11} className="inline mr-1" />{merchant.city || "Location to be confirmed"}</p></div></header>{merchant.products.length ? merchant.products.filter((p) => !query || merchant.businessName.toLowerCase().includes(query.toLowerCase()) || p.name.toLowerCase().includes(query.toLowerCase()) || merchant.city?.toLowerCase().includes(query.toLowerCase())).map((product) => <div className="product-row" key={product.id}><div><button className="product-name-button" onClick={() => setDetail({ product, merchant })}>{product.name}</button><p>{product.category}</p></div><span className="text-sm whitespace-nowrap">{formatZar(product.price)}</span><button aria-label={`Add ${product.name} to basket`} onClick={() => add(product, merchant)}><Plus size={18} /></button></div>) : <p className="text-muted text-sm py-4">No available products listed yet.</p>}{merchant.productCount > merchant.products.length && <p className="text-xs text-muted mt-3">Showing the available catalogue selection.</p>}</article>)}</div>}</div><CartSummary /></div><p role="status" className="sr-only">{added}</p>
    {detail && <ProductDetail detail={detail} onClose={() => setDetail(null)} onAdd={() => { add(detail.product, detail.merchant); setDetail(null); }} />}
    </main></AppShell>;
}
function ProductDetail({ detail, onClose, onAdd }: { detail: { product: Product; merchant: Merchant }; onClose: () => void; onAdd: () => void }) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { dialog?.showModal(); return () => dialog?.close(); }, [dialog]);
  return <dialog ref={setDialog} className="product-dialog" onCancel={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div><header className="flex justify-between items-center"><span className="eyebrow">{detail.merchant.businessName}</span><button className="icon-button" aria-label="Close product details" onClick={onClose} autoFocus><X size={20} /></button></header><ShoppingBag size={48} strokeWidth={1.2} className="text-primary my-6" /><h2 className="type-title">{detail.product.name}</h2><p className="text-muted my-3">{detail.product.category}</p><p className="text-2xl mb-6">{formatZar(detail.product.price)}</p><p className="text-sm text-muted mb-6">Listed by this merchant. Availability and fulfilment details must be confirmed before ordering.</p><button className="action-primary w-full" onClick={onAdd}><Plus size={17} /> Add to basket</button></div></dialog>;
}
