"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin, Plus, RefreshCw, Search, Store, X, Grid2X2, Hamburger, CookingPot, Croissant, Carrot, Beef, Milk, Wine, ShoppingBasket, Candy, Snowflake, Package, Sparkles, ChevronDown, Flame, type LucideIcon } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import { aisleOf, presentAisles } from "@/lib/aisles";
import { PILOT_PROPOSAL_NO_ORDERS, PILOT_PROPOSAL_STOREFRONT, PILOT_PROPOSAL_TAG } from "@/lib/pilot-proposal";
import { CartSummary } from "@/components/marketplace/catalogue";
import { MerchantLogo } from "@/components/marketplace/merchant-logo";
import { storefrontArea, storefrontBrandName } from "@/lib/storefront-identity";
import { filterStorefrontProducts } from "@/lib/storefront-search";
import { productDetail, storefrontImage, storefrontSelection, storefrontBrowseOrder, type StorefrontSort } from "@/lib/storefront-design";
import "./storefront.css";
import type { PublicMerchantOperating, PublicMerchantServiceIntake } from "@/app/api/vendors/catalog/route";

type Product = { id: string; name: string; price: number; category: string; aisle?: string | null; description?: string | null; imageUrl?: string | null; servedHot?: boolean; priceConfirmed?: boolean };
type Merchant = { id: string; businessName: string; city?: string; services: string[]; products: Product[]; productCount: number; proposalOnly?: boolean; featured?: boolean; logoUrl?: string | null; logoOnDark?: boolean; operating?: PublicMerchantOperating };
const aisleIcons: Record<string, LucideIcon> = { All: Grid2X2, "Fast food": Hamburger, "Ready meals": CookingPot, Bakery: Croissant, "Fresh produce": Carrot, Butchery: Beef, Deli: Beef, "Dairy & eggs": Milk, Beverages: Wine, Snacks: ShoppingBasket, "Sweets & chocolate": Candy, "Chilled treats": Snowflake, Frozen: Snowflake, Pantry: Package, Groceries: ShoppingBasket, Household: Sparkles, "Personal care": Sparkles, "Health & beauty": Sparkles };
const PAGE_SIZE = 24;
const coverImages: Record<string, string> = { vendor_freshstop_umkomaas: "freshstop-cover", vendor_foodlovers_proposal: "foodlovers-cover" };

export function Storefront({ merchantId }: { merchantId: string }) {
  return <MerchantStorefront key={merchantId} merchantId={merchantId} />;
}

function MerchantStorefront({ merchantId }: { merchantId: string }) {
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [operatingReadFailed, setOperatingReadFailed] = useState(false);
  const [serviceIntake, setServiceIntake] = useState<PublicMerchantServiceIntake | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedAisle, setSelectedAisle] = useState("All");
  const [sort, setSort] = useState<StorefrontSort>("store");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [fulfillment, setFulfillment] = useState<"delivery" | "collection">("delivery");
  const [added, setAdded] = useState("");
  const [coverFailed, setCoverFailed] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [areaOpen, setAreaOpen] = useState(false);
  const [areaDraft, setAreaDraft] = useState("");
  const city = useSession((s) => s.city);
  const location = useSession((s) => s.location);
  const setProfile = useSession((s) => s.setProfile);
  const area = storefrontArea(city, location);
  const brandName = merchant ? storefrontBrandName(merchant.id, merchant.proposalOnly) : null;
  const displayName = brandName ?? merchant?.businessName ?? "";
  const cover = brandName && !coverFailed ? coverImages[merchantId] : null;
  const searchRef = useRef<HTMLInputElement>(null);
  const hasLoaded = useRef(false);
  const addToCart = useSession((s) => s.addToCart);

  useEffect(() => {
    let cancelled = false;
    let request: AbortController | null = null;
    function load() {
      if (cancelled || request) return;
      const controller = new AbortController();
      request = controller;
      void fetch(`/api/vendors/catalog?merchant=${encodeURIComponent(merchantId)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]), cache: "no-store" })
      .then(async (res) => { if (!res.ok) throw new Error("unavailable"); return res.json(); })
      .then((data) => {
        if (cancelled || controller.signal.aborted) return;
        const found = Array.isArray(data.merchants) ? data.merchants.find((m: Merchant) => m.id === merchantId) : null;
        setMerchant(found ?? null);
        const intake = data.serviceIntake as PublicMerchantServiceIntake | undefined;
        // Missing/malformed intake facts never restore a permissive fallback.
        setServiceIntake(intake && ["OPEN", "PAUSED", "UNKNOWN"].includes(intake.delivery) && ["OPEN", "PAUSED", "UNKNOWN"].includes(intake.collection) && typeof intake.checkedAt === "string" && Number.isFinite(Date.parse(intake.checkedAt)) ? intake : null);
        hasLoaded.current = Boolean(found);
        setOperatingReadFailed(false);
        setError(found ? "" : "This merchant is not listed.");
      })
      .catch((err) => { if (!cancelled && !controller.signal.aborted && err.name !== "AbortError") { if (hasLoaded.current) setOperatingReadFailed(true); else setError("We couldn’t load this store. Please try again in a moment."); } })
      .finally(() => { if (request === controller) request = null; if (!cancelled && !controller.signal.aborted) setLoading(false); });
    }
    load();
    const timer = setInterval(load, 30_000);
    const focus = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => { cancelled = true; request?.abort(); clearInterval(timer); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [merchantId, attempt]);

  const products = useMemo(() => merchant?.id === merchantId ? storefrontBrowseOrder(merchant.products, merchantId, merchant.proposalOnly) : [], [merchant, merchantId]);
  const aisles = useMemo(() => presentAisles(products.map((p) => p.aisle)), [products]);
  const searched = useMemo(() => filterStorefrontProducts(products, query), [products, query]);
  const visible = useMemo(() => storefrontSelection(products, query, selectedAisle, sort), [products, query, selectedAisle, sort]);
  const shown = visible.slice(0, limit);
  const hasIllustrations = products.some((p) => storefrontImage(p, merchant?.proposalOnly)?.illustration);
  // Older responses permit draft baskets under the existing compatibility
  // rules. Explicit unknown/denied or failed freshness reads never look open.
  const merchantCanRequest = Boolean(merchant && !merchant.proposalOnly && !operatingReadFailed && (merchant.operating?.canRequestNewOrder ?? true));
  const deliveryIntake = operatingReadFailed ? "UNKNOWN" : serviceIntake?.delivery ?? "UNKNOWN";
  const collectionIntake = operatingReadFailed ? "UNKNOWN" : serviceIntake?.collection ?? "UNKNOWN";
  const selectedIntake = fulfillment === "delivery" ? deliveryIntake : collectionIntake;
  const alternativeIntake = fulfillment === "delivery" ? collectionIntake : deliveryIntake;
  const canRequest = merchantCanRequest && selectedIntake === "OPEN";
  const operatingStatus = operatingReadFailed ? "UNKNOWN" : merchant?.operating?.status ?? "UNKNOWN";
  const operatingLabel = { OPEN: "Taking new order requests", PAUSED: "New orders paused", CLOSED: "Closed for new orders", AT_CAPACITY: "Not taking new orders right now", UNKNOWN: "Ordering availability unverified" }[operatingStatus];
  const intakeLabel = selectedIntake === "UNKNOWN" ? "Service request availability unverified" : deliveryIntake === "PAUSED" && collectionIntake === "PAUSED" ? "New orders paused" : selectedIntake === "PAUSED" ? `${fulfillment === "delivery" ? "Delivery" : "Collection"} requests paused` : operatingLabel;
  const intakeNotice = selectedIntake === "UNKNOWN"
    ? "We could not confirm whether this service is taking new requests. You can still browse; check availability again before reviewing a request."
    : selectedIntake === "PAUSED"
      ? deliveryIntake === "PAUSED" && collectionIntake === "PAUSED"
        ? "New delivery and collection requests are paused. Your basket is kept and you can still browse."
        : alternativeIntake === "OPEN"
          ? `${fulfillment === "delivery" ? "Delivery" : "Collection"} requests are paused. You can choose ${fulfillment === "delivery" ? "collection" : "delivery"} yourself; the store, stock and service eligibility are still checked at review.`
          : `${fulfillment === "delivery" ? "Delivery" : "Collection"} requests are paused. Other request availability could not be confirmed. You can still browse and keep your basket.`
      : null;
  function clearSearch(all = false) { setQuery(""); setLimit(PAGE_SIZE); if (all) setSelectedAisle("All"); searchRef.current?.focus(); }
  function add(product: Product) {
    if (!merchant || merchant.proposalOnly) { setAdded(PILOT_PROPOSAL_NO_ORDERS); return; }
    if (!canRequest) { setAdded("This store cannot take a new order right now. You can still browse its catalogue."); return; }
    const result = addToCart({ id: product.id, name: product.name, price: product.price, vendor: displayName, vendorId: merchant.id, category: product.category });
    setAdded(result.ok ? `${product.name} added to your basket` : result.message);
  }
  if (loading || (!error && merchant?.id !== merchantId)) return <AppShell><main id="main-content" className="container-app"><div className="empty-panel" role="status"><RefreshCw className="animate-spin" size={24} /><h2>Opening the store…</h2></div></main></AppShell>;
  if (error || !merchant) return <AppShell><main id="main-content" className="container-app"><div className="empty-panel" role="alert"><Store size={34} /><h2>A moment, please.</h2><p>{error || "This merchant is not listed."}</p><button className="action-secondary" onClick={() => { setLoading(true); setAttempt((previous) => previous + 1); }}><RefreshCw size={15} /> Try again</button></div></main></AppShell>;

  return <AppShell><main id="main-content" className="container-app storefront-design">
    <header className="sf-header">
      <div className={"sf-profile" + (cover ? " sf-profile--with-cover" : "")}>
        {cover && <div className="sf-cover" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- responsive static art direction without an image proxy */}
          <img src={`/images/storefront/${cover}.webp`} srcSet={`/images/storefront/${cover}-small.webp 960w, /images/storefront/${cover}.webp 1920w`} sizes="(max-width: 760px) 100vw, 1200px" width={1920} height={768} alt="" fetchPriority="high" decoding="async" onError={() => setCoverFailed(true)} />
        </div>}
      <div className="sf-identity"><MerchantLogo name={displayName} logoUrl={merchant.logoUrl} onDark={merchant.logoOnDark} size="lg" /><div><h1>{displayName}</h1><p className="sf-meta"><MapPin size={13} aria-hidden />{brandName ? (area ? `Shopping for ${area}` : "Choose your shopping area") : merchant.city || "Location to be confirmed"}<span aria-hidden>·</span>{merchant.productCount} items</p></div></div>
      </div>
      {brandName && <div className="sf-area">
        <button type="button" className="action-secondary sf-area-toggle" aria-expanded={areaOpen} aria-controls="storefront-area-form" onClick={() => { setAreaDraft(area); setAreaOpen(!areaOpen); }}><MapPin size={15} aria-hidden />{area ? "Change shopping area" : "Set your location"}</button>
        {areaOpen && <form id="storefront-area-form" className="sf-area-form" onSubmit={(event) => { event.preventDefault(); const next = areaDraft.trim(); if (!next) return; setProfile({ city: next, location: null }); setAreaOpen(false); }}>
          <label htmlFor="storefront-area">City or area</label><div><input id="storefront-area" className="input-field" value={areaDraft} onChange={(event) => setAreaDraft(event.target.value)} maxLength={120} required placeholder="Enter your city or area" /><button className="action-primary" type="submit">Save area</button></div>
        </form>}
        <p role="status">{area ? `Shopping for ${area}. ` : "Browse from any area. "}Your local branch, prices and availability need confirmation.</p>
      </div>}
      {merchant.proposalOnly && <details className="sf-notice"><summary><span><strong>{PILOT_PROPOSAL_TAG}</strong><span>Prices and availability need merchant confirmation.</span></span><ChevronDown size={17} aria-hidden /></summary><p>{PILOT_PROPOSAL_STOREFRONT}</p></details>}
      {!merchant.proposalOnly && <section className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4 text-sm" aria-label="Store ordering availability">
        <p className="font-semibold" role="status">{merchantCanRequest ? intakeLabel : operatingLabel}</p>
        {intakeNotice && <p className="mt-1 text-muted" role="status">{intakeNotice}</p>}
        {(!merchantCanRequest || selectedIntake === "OPEN") && <p className="mt-1 text-muted">{operatingReadFailed ? "We could not refresh ordering availability. The catalogue is still here to browse; check again before starting a new order." : merchant.operating?.reason ?? "Opening hours and order limits are unverified. You can prepare a basket; availability is checked again when you review."}</p>}
        <p className="mt-2 text-xs text-muted">These controls apply to new orders. Existing confirmed orders continue.</p>
        {merchant.operating?.checkedAt && Number.isFinite(Date.parse(merchant.operating.checkedAt)) && <p className="mt-1 text-xs text-muted">Last checked {new Date(merchant.operating.checkedAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST.</p>}
        {serviceIntake && <p className="mt-1 text-xs text-muted">Request availability checked {new Date(serviceIntake.checkedAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST. A request still needs a valid quote and fulfilment confirmation.</p>}
        <button type="button" className="text-link mt-2" onClick={() => setAttempt(previous => previous + 1)}>Check ordering availability</button>
      </section>}
      <label className="sf-search"><Search size={19} aria-hidden /><span className="sr-only">Search {displayName}</span><input ref={searchRef} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} placeholder="Search this store" />{query && <button type="button" aria-label="Clear search" onClick={() => clearSearch()}><X size={18} aria-hidden /></button>}</label>
      {!merchant.proposalOnly && <div><div className="fulfilment-toggle" role="group" aria-label="How would you like your order"><button type="button" disabled={deliveryIntake !== "OPEN"} aria-pressed={fulfillment === "delivery"} onClick={() => setFulfillment("delivery")}>Delivery</button><button type="button" disabled={collectionIntake !== "OPEN"} aria-pressed={fulfillment === "collection"} onClick={() => setFulfillment("collection")}>Collection</button></div><p className="storefront-fee">{fulfillment === "delivery" ? "Delivery fee and arrival time are calculated from your address at review." : "Collect from the merchant. Confirm their hours before you travel."}</p></div>}
    </header>
    {!!aisles.length && <nav className="sf-aisles" aria-label="Shop by aisle">{["All", ...aisles].map((aisle) => { const Icon = aisleIcons[aisle] ?? Package; const count = aisle === "All" ? searched.length : searched.filter((p) => aisleOf(p.aisle) === aisle).length; return <button type="button" key={aisle} aria-pressed={selectedAisle === aisle} onClick={() => { setSelectedAisle(aisle); setLimit(PAGE_SIZE); }}><Icon size={18} aria-hidden /><span>{aisle}</span><small>{count}</small></button>; })}</nav>}
    <div className="sf-toolbar"><div><h2>{selectedAisle === "All" ? "Shop the store" : selectedAisle}</h2><p>{visible.length} {visible.length === 1 ? "item" : "items"}{query.trim() ? ` matching “${query.trim()}”` : " to browse"}</p></div><label className="sf-sort"><span className="sr-only">Sort products</span><select value={sort} onChange={(e) => { setSort(e.target.value as StorefrontSort); setLimit(PAGE_SIZE); }}><option value="store">Browse order</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option><option value="name">Name: A to Z</option></select><ChevronDown size={15} aria-hidden /></label></div>
    {hasIllustrations && <p className="sf-image-note">{cover ? "Cover imagery and images marked ‘Illustration’ are illustrative, not merchant photography." : "Images marked ‘Illustration’ show the product type, not merchant photography."}</p>}
    <div className={"catalogue-layout" + (merchant.proposalOnly ? " is-single" : "")}><div>
      {!visible.length ? <div className="empty-panel"><Search size={32} /><h2>{query || selectedAisle !== "All" ? "Nothing matches just yet." : "No products listed yet."}</h2>{query || selectedAisle !== "All" ? <button className="action-secondary" onClick={() => clearSearch(true)}>Reset search and aisle</button> : <Link className="action-secondary" href="/explore">Browse other merchants <ArrowUpRight size={16} /></Link>}</div> : <><div className="sf-grid">{shown.map((product) => { const image = failedImages.has(product.id) ? null : storefrontImage(product, merchant.proposalOnly); const Icon = aisleIcons[aisleOf(product.aisle)] ?? Package; const detail = productDetail(product.description); return <article className="sf-card" key={product.id}><div className="sf-art">
        {/* eslint-disable-next-line @next/next/no-img-element -- retain merchant control of external photography */}
        {image ? <img src={image.src} alt="" loading="lazy" decoding="async" onError={() => setFailedImages((previous) => new Set(previous).add(product.id))} /> : <div className="sf-image-pending"><Icon size={40} strokeWidth={1.25} aria-hidden /><span>Product image pending</span></div>}
        {image?.illustration && <span className="sf-illustration">Illustration</span>}{product.servedHot && <span className="sf-hot"><Flame size={12} aria-hidden />Served hot</span>}{!merchant.proposalOnly && <button type="button" className="sf-add" disabled={!canRequest} aria-label={`Add ${product.name} to basket`} onClick={() => add(product)}><Plus size={20} aria-hidden /></button>}
      </div><div className="sf-card-copy"><h3>{product.name}</h3><p className="sf-price">{formatZar(product.price)}{(product.priceConfirmed === false || merchant.proposalOnly) && <small>Indicative</small>}</p>{detail && <p className="sf-detail">{detail}</p>}<p className="sf-product-aisle">{aisleOf(product.aisle)}</p></div></article>; })}</div><div className="sf-loadmore"><p role="status" aria-live="polite">Showing {shown.length} of {visible.length} items</p>{shown.length < visible.length && <button type="button" className="action-secondary" onClick={() => setLimit((previous) => previous + PAGE_SIZE)}>Show more products <Plus size={16} aria-hidden /></button>}</div></>}
    </div>{!merchant.proposalOnly && <fieldset disabled={!canRequest} className="m-0 min-w-0 border-0 p-0"><CartSummary reviewLink={canRequest} href={"/order?fulfillment=" + fulfillment} /></fieldset>}</div>
    <p className="sr-only" role="status" aria-live="polite">{visible.length} {visible.length === 1 ? "item" : "items"}{query.trim() ? ` matching ${query.trim()}` : " listed"} in {selectedAisle === "All" ? "all aisles" : selectedAisle}.</p>{added && <p className="sr-only" role="status">{added}</p>}
  </main></AppShell>;
}
