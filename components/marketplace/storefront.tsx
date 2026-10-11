"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin, Plus, RefreshCw, Search, Store, X } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useSession } from "@/lib/store";
import { formatZar } from "@/lib/utils";
import { aisleOf, presentAisles } from "@/lib/aisles";
import { PILOT_PROPOSAL_NO_ORDERS, PILOT_PROPOSAL_STOREFRONT, PILOT_PROPOSAL_TAG } from "@/lib/pilot-proposal";
import { CartSummary } from "@/components/marketplace/catalogue";
import { MerchantLogo } from "@/components/marketplace/merchant-logo";
import { filterStorefrontProducts } from "@/lib/storefront-search";

/**
 * One merchant's own storefront.
 *
 * The browse list shows many merchants with a few products each; this shows a
 * single shop the way a shopper walks it — aisle by aisle, with the shelf in a
 * row you scroll rather than a list you page through.
 *
 * Deliberately absent: ratings, review counts, "popular", "bestseller",
 * "trending" and struck-through discount pricing. Those are the things a
 * marketplace storefront usually leads with, and we have none of the data behind
 * any of them. A percentage nobody measured is worse than no percentage, so the
 * shelf carries only what is true: the merchant's price, their own wording, and
 * whether the item is served hot.
 */

type Product = {
  id: string;
  name: string;
  price: number;
  category: string;
  aisle?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  servedHot?: boolean;
  priceConfirmed?: boolean;
};

type Merchant = {
  id: string;
  businessName: string;
  city?: string;
  services: string[];
  products: Product[];
  productCount: number;
  proposalOnly?: boolean;
  featured?: boolean;
  logoUrl?: string | null;
  logoOnDark?: boolean;
};

function slug(aisle: string) {
  return "aisle-" + aisle.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function Storefront({ merchantId }: { merchantId: string }) {
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [fulfillment, setFulfillment] = useState<"delivery" | "collection">("delivery");
  const [added, setAdded] = useState("");
  const addToCart = useSession((s) => s.addToCart);
  const railRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/vendors/catalog?merchant=${encodeURIComponent(merchantId)}`, { signal: controller.signal })
      .then(async (res) => { if (!res.ok) throw new Error("unavailable"); return res.json(); })
      .then((data) => {
        const found = Array.isArray(data.merchants) ? data.merchants[0] : null;
        setMerchant(found ?? null);
        setError(found ? "" : "This merchant is not listed.");
      })
      .catch((err) => { if (err.name !== "AbortError") setError("We couldn’t load this store. Please try again in a moment."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [merchantId, attempt]);

  const visible = useMemo(() => {
    return filterStorefrontProducts(merchant?.products ?? [], query);
  }, [merchant, query]);

  const aisles = useMemo(() => presentAisles(visible.map((p) => p.aisle)), [visible]);

  function add(product: Product) {
    if (!merchant || merchant.proposalOnly) {
      setAdded(PILOT_PROPOSAL_NO_ORDERS);
      return;
    }
    const result = addToCart({ id: product.id, name: product.name, price: product.price, vendor: merchant.businessName, vendorId: merchant.id, category: product.category });
    setAdded(result.ok ? `${product.name} added to your basket` : result.message);
  }

  function jump(aisle: string) {
    const section = document.getElementById(slug(aisle));
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  }

  function clearSearch() {
    setQuery("");
    searchRef.current?.focus();
  }

  if (loading) {
    return <AppShell><main id="main-content" className="container-app"><div className="empty-panel" role="status"><RefreshCw className="animate-spin" size={24} /><h2>Opening the store…</h2></div></main></AppShell>;
  }

  if (error || !merchant) {
    return (
      <AppShell>
        <main id="main-content" className="container-app">
        <div className="empty-panel" role="alert">
          <Store size={34} />
          <h2>A moment, please.</h2>
          <p>{error || "This merchant is not listed."}</p>
          <button className="action-secondary" onClick={() => { setLoading(true); setAttempt(attempt + 1); }}><RefreshCw size={15} /> Try again</button>
        </div>
        </main>
      </AppShell>
    );
  }

  const card = (product: Product) => (
    <article className="shelf-card" key={product.id}>
      <div className="shelf-art">
        {product.imageUrl
          /* eslint-disable-next-line @next/next/no-img-element -- next/image would proxy and cache the merchant's imagery onto our infrastructure; referencing it leaves it under their control */
          ? <img src={product.imageUrl} alt="" aria-hidden loading="lazy" />
          : <span className="shelf-art-fallback" aria-hidden>{product.name.trim().charAt(0).toUpperCase()}</span>}
        {!merchant.proposalOnly && <button type="button" className="shelf-add" style={{ minWidth: 44, minHeight: 44 }} aria-label={`Add ${product.name} to basket`} onClick={() => add(product)}>
          <Plus size={19} aria-hidden="true" />
        </button>}
      </div>
      <p className="shelf-price">
        {formatZar(product.price)}
        {(product.priceConfirmed === false || merchant.proposalOnly) && <small> indicative</small>}
      </p>
      <h3>{product.name}</h3>
      {(product.description || product.servedHot) && (
        <p className="shelf-note">
          {product.servedHot && <span className="shelf-hot">Served hot</span>}
          {product.description}
        </p>
      )}
    </article>
  );

  return (
    <AppShell>
      {/* The page container every other page uses: without it the store sat
          flush against both edges of the screen, under a centred header. */}
      <main id="main-content" className="container-app">
      <header className="storefront-hero">
        <div>
          <p className="eyebrow">THE NOWWW MARKETPLACE</p>
          <div className="storefront-identity">
            <MerchantLogo name={merchant.businessName} logoUrl={merchant.logoUrl} onDark={merchant.logoOnDark} size="lg" />
            <h1>{merchant.businessName}{merchant.featured && <span className="featured-tag">Featured</span>}</h1>
          </div>
          <p className="storefront-meta">
            <MapPin size={13} aria-hidden /> {merchant.city || "Location to be confirmed"}
            <span aria-hidden> · </span>
            {merchant.productCount} items
          </p>
          {merchant.proposalOnly && (
            <p role="note" className="storefront-flag"><strong>{PILOT_PROPOSAL_TAG}.</strong> {PILOT_PROPOSAL_STOREFRONT}</p>
          )}
        </div>

        <div className="storefront-controls">
          {!merchant.proposalOnly && <><div className="fulfilment-toggle" role="group" aria-label="How would you like your order">
            <button type="button" aria-pressed={fulfillment === "delivery"} onClick={() => setFulfillment("delivery")}>Delivery</button>
            <button type="button" aria-pressed={fulfillment === "collection"} onClick={() => setFulfillment("collection")}>Collection</button>
          </div>
          <p className="storefront-fee">
            {fulfillment === "delivery"
              // No invented fee or arrival time. Both depend on the customer's
              // address, and the server prices them from a real route at review.
              ? "Delivery fee and arrival time are calculated from your address at review."
              : "Collect from the merchant. Confirm their hours before you travel."}
          </p>
          </>}
          <label className="storefront-search">
            <Search size={17} aria-hidden />
            <span className="sr-only">Search {merchant.businessName}</span>
            <input
              ref={searchRef}
              style={{ minWidth: 0 }}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${merchant.businessName}`}
            />
            {query && <button type="button" aria-label="Clear search" style={{ minWidth: 44, minHeight: 44 }} onClick={clearSearch}><X size={15} /></button>}
          </label>
        </div>
      </header>

      <p role="status" aria-live="polite" className="sr-only">
        {query.trim() ? `${visible.length} ${visible.length === 1 ? "result" : "results"} for ${query.trim()}` : `${visible.length} items listed`}
      </p>

      {!!aisles.length && (
        <nav className="aisle-chips" aria-label="Shop by aisle">
          {aisles.map((aisle) => (
            <button type="button" key={aisle} onClick={() => jump(aisle)}>{aisle}</button>
          ))}
        </nav>
      )}

      {/* A pilot proposal has no basket, so its shelves take the basket's column too. */}
      <div className={"catalogue-layout" + (merchant.proposalOnly ? " is-single" : "")}>
        <div>
          {!visible.length ? (
            <div className="empty-panel">
              <Store size={38} strokeWidth={1.3} />
              <h2>{query ? "Nothing matches just yet." : "No products listed yet."}</h2>
              {query
                ? <button className="action-secondary" onClick={clearSearch}>Clear search</button>
                : <Link className="action-secondary" href="/explore">Browse other merchants <ArrowUpRight size={16} /></Link>}
            </div>
          ) : (
            aisles.map((aisle) => {
              const items = visible.filter((p) => aisleOf(p.aisle) === aisle);
              return (
                <section className="aisle-section" id={slug(aisle)} key={aisle} tabIndex={-1} aria-labelledby={`${slug(aisle)}-heading`}>
                  <div className="aisle-heading">
                    <h2 id={`${slug(aisle)}-heading`}>{aisle}</h2>
                    <span>{items.length}</span>
                  </div>
                  <div className="shelf-rail" tabIndex={0} role="region" aria-label={`${aisle} products`} ref={(el) => { railRefs.current[aisle] = el; }}>
                    {items.map(card)}
                  </div>
                </section>
              );
            })
          )}
        </div>
        {!merchant.proposalOnly && <CartSummary href={"/order?fulfillment=" + fulfillment} />}
      </div>
      <p role="status" className="sr-only">{added}</p>
      </main>
    </AppShell>
  );
}
