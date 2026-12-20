"use client";
import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryCategory, NOT_IN_PILOT, PILOT_GROCERY_NOTE } from "@/lib/pilot-discovery-scope";
import Link from "next/link";
import { useRef } from "react";
import { ChevronLeft, Search, X, ArrowUpRight } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useNoah } from "@/components/agent/use-noah";
import { detectSafety } from "@/lib/safety";
import { categoryById, subcategoryOf, type Category } from "@/lib/explore/taxonomy";
import { closestOf, merchantsInCategory, merchantsNamed, problemFor, relevanceFor, searchProducts } from "@/lib/explore/match";
import { ExploreIcon, ExploreSculptedIcon } from "./icon";
import { MerchantObject } from "./merchant-object";
import { ProductObject } from "./product-object";
import { BasketBar } from "./basket-bar";
import { ExploreNoah } from "./explore-noah";
import { useExploreData } from "./use-explore-data";
import { useExploreFilters } from "./use-explore-filters";
import { ControlRoomEntry } from "@/components/control-room/control-room-entry";
import { AskNoahRow, categoryHref, LoadState, OfficialHelp, PlaceLine, scrollBehavior, useAddToBasket } from "./explore-parts";

export function CategoryView({ categoryId }: { categoryId: string }) {
  const category = categoryById(categoryId) as Category;
  const pilotCategory = isPilotDiscoveryCategory(categoryId);
  const data = useExploreData();
  const { add, announcement } = useAddToBasket();
  const { params, update } = useExploreFilters();
  const subcategory = subcategoryOf(category, params.get("sub"));
  const query = params.get("q") ?? "";
  const q = query.trim();
  const view = params.get("view") === "products" || (q && params.get("view") !== "businesses") ? "products" : "businesses";
  const priceFilter = params.get("price") === "100";
  const sort = params.get("sort") ?? "relevance";
  const shown = Math.max(24, Math.min(1000, Number(params.get("shown")) || 24));
  const noah = useNoah({ city: data.place?.label });
  const noahPanel = useRef<HTMLElement>(null);
  const where = subcategory?.label ?? category.label;
  const context = "The customer is browsing " + category.label + (subcategory ? " / " + subcategory.label : "") + " on NOWWW Explore." + (q ? " Search: " + q + "." : "");
  const results = merchantsInCategory(data.merchants, categoryId, subcategory?.id);
  const namedIds = new Set(q ? merchantsNamed(results.map((r) => r.merchant), q).map((m) => m.id) : []);
  const productPool = results.map((r) => ({ ...r.merchant, products: r.matches }));
  const productHits = q ? searchProducts(productPool, q, 10000) : productPool.flatMap((merchant) => merchant.products.map((product) => ({ merchant, product })));
  // A business-name search also exposes its relevant offerings in product view.
  const hitIds = new Set(productHits.map((h) => h.product.id));
  if (q) for (const merchant of productPool) if (namedIds.has(merchant.id)) for (const product of merchant.products) if (!hitIds.has(product.id)) productHits.push({ merchant, product });
  const hits = productHits.filter((h) => !priceFilter || h.product.price <= 100).sort((a, b) => {
    const pilot = Number(Boolean(a.merchant.proposalOnly)) - Number(Boolean(b.merchant.proposalOnly));
    if (pilot) return pilot;
    if (sort === "price") return a.product.price - b.product.price;
    if (sort === "distance") return (a.merchant.distanceKm ?? Infinity) - (b.merchant.distanceKm ?? Infinity);
    return 0;
  });
  const matchingIds = new Set(hits.map((h) => h.merchant.id));
  const businesses = results.map((r) => ({ ...r, matches: q || priceFilter ? hits.filter((h) => h.merchant.id === r.merchant.id).map((h) => h.product) : r.matches })).filter((r) => (!q && !priceFilter) || matchingIds.has(r.merchant.id) || (!priceFilter && namedIds.has(r.merchant.id))).sort((a, b) => {
    const pilot = Number(Boolean(a.merchant.proposalOnly)) - Number(Boolean(b.merchant.proposalOnly));
    if (pilot) return pilot;
    if (sort === "distance") return (a.merchant.distanceKm ?? Infinity) - (b.merchant.distanceKm ?? Infinity);
    if (sort === "price") return Math.min(...a.matches.map((p) => p.price)) - Math.min(...b.matches.map((p) => p.price));
    return 0;
  });
  const closest = closestOf(results.map((r) => r.merchant));
  const problem = q ? problemFor(q) : null;
  const danger = q ? detectSafety(q) : null;
  const talking = noah.messages.length > 0 || noah.loading;
  const ready = !data.loading && !data.error;
  function choose(id: string | null) { update({ sub: id, q: null, shown: null }, true); }
  function ask(text: string) {
    if (!text.trim() || noah.loading) return;
    void noah.send(text.trim(), { context });
    requestAnimationFrame(() => noahPanel.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
  }
  const count = view === "products" ? hits.length : businesses.length;
  return <AppShell><main id="main-content" className="container-app explore-page category-discovery" data-category={categoryId}>
    <Link href="/explore" className="category-back"><ChevronLeft size={16} aria-hidden />Explore / <span>{category.label}</span></Link>
    <header className={"category-hero is-" + category.kind + (pilotCategory ? "" : " " + pilot.muted)}>
      <div><span className="eyebrow">{category.kind === "commerce" ? "FIND YOUR EVERYDAY" : category.kind === "urgent" ? "HELP & ASSISTANCE" : "MORE WAYS TO GET IT DONE"}</span><h1>{category.label}</h1><p>{category.blurb}</p><small className={pilot.note}>{pilotCategory ? PILOT_GROCERY_NOTE : NOT_IN_PILOT}</small></div>
      <span className="category-hero-icon"><ExploreSculptedIcon name={category.icon} categoryId={category.id} /></span>
    </header>
    <PlaceLine data={data} />
    {category.kind === "urgent" && <><OfficialHelp /><ControlRoomEntry /></>}
    {category.notice && <p role="note" className="category-notice">{category.notice}</p>}
    {category.journeys && <div className={"category-journeys" + (pilotCategory ? "" : " " + pilot.muted)}>{category.journeys.map((j) => <Link key={j.href} className="action-primary" href={j.href}><ExploreIcon name={j.icon} size={18} />{j.label}<ArrowUpRight size={16} aria-hidden /></Link>)}<p>Choose your route to check pricing and availability.</p></div>}
    <form role="search" className="explore-search" onSubmit={(e) => e.preventDefault()}><label><Search size={19} aria-hidden /><span className="sr-only">Search {category.label}</span><input type="search" value={query} onChange={(e) => update({ q: e.target.value || null, shown: null })} placeholder={category.searchPlaceholder} enterKeyHint="search" autoComplete="off" maxLength={200} />{query && <button type="button" aria-label="Clear search" onClick={() => update({ q: null, shown: null })}><X size={16} /></button>}</label></form>
    <nav className={"aisle-chips" + (pilotCategory ? "" : " " + pilot.muted)} aria-label={category.label + " sections"}><button type="button" aria-pressed={!subcategory} onClick={() => choose(null)}>All {category.label}</button>{category.subcategories.map((s) => <button type="button" key={s.id} aria-pressed={subcategory?.id === s.id} onClick={() => choose(s.id)}><ExploreIcon name={s.icon} size={16} raised />{s.label}</button>)}</nav>
    {talking && <ExploreNoah noah={noah} context={context} panelRef={noahPanel} />}
    {danger && category.kind !== "urgent" && <OfficialHelp />}
    {problem && <section className="problem-card" aria-labelledby="problem-title"><h2 id="problem-title">{problem.label}</h2><p>Choose a starting point. Availability depends on listed providers.</p><div className="need-rail" role="alert">{problem.subcategoryIds.map((id) => { const target = categoryById(problem.categoryId); const s = target ? subcategoryOf(target, id) : null; return s ? <Link key={id} className="need-chip" href={categoryHref(problem.categoryId, id)}><ExploreIcon name={s.icon} size={16} raised />{s.label}</Link> : null; })}</div></section>}
    <div className="discovery-controls">
      <div className="discovery-view" aria-label="Browse by"><button type="button" aria-pressed={view === "businesses"} onClick={() => update({ view: "businesses", shown: null }, true)}>Businesses</button><button type="button" aria-pressed={view === "products"} onClick={() => update({ view: "products", shown: null }, true)}>Products & offerings</button></div>
      <div className="discovery-filters"><button type="button" className="need-chip" aria-pressed={priceFilter} onClick={() => update({ price: priceFilter ? null : "100", shown: null }, true)}>Under R100</button><label><span className="sr-only">Sort results</span><select aria-label="Sort results" value={sort} onChange={(e) => update({ sort: e.target.value, shown: null }, true)}><option value="relevance">Recommended order</option><option value="price">Price: low to high</option>{data.located && <option value="distance">Nearest listed</option>}</select></label></div>
    </div>
    {!ready ? <LoadState data={data} /> : <section aria-labelledby="category-results-title">
      <div className="explore-section-title"><h2 id="category-results-title">{q ? "Results for “" + q + "”" : subcategory?.label ?? (view === "products" ? "Discover across businesses" : "Businesses to explore")}</h2><span role="status">{count} {view === "products" ? "offerings" : "businesses"}</span></div>
      {count > 0 ? <>{view === "products" ? <ul className="product-objects discovery-products">{hits.slice(0, shown).map((h) => <ProductObject key={h.merchant.id + h.product.id} product={h.product} merchant={h.merchant} onAdd={() => add(h.product, h.merchant)} />)}</ul> : <div className="merchant-objects">{businesses.slice(0, shown).map((r, i) => <MerchantObject key={r.merchant.id} hero={i === 0 && Boolean(r.merchant.featured) && !r.merchant.proposalOnly} merchant={r.merchant} kind={category.kind} reason={relevanceFor(r.merchant, { closestId: closest, matches: r.matches.length, inWhat: where })} preview={r.matches.slice(0, 8)} onAdd={add} />)}</div>}{count > shown && <button type="button" className="action-secondary discovery-more" onClick={() => update({ shown: String(shown + 24) })}>Show more results</button>}</> : <div className="category-empty"><span className="category-empty-icon"><ExploreIcon name={subcategory?.icon ?? category.icon} size={28} /></span><h2>{q || priceFilter ? "No matches with these filters." : "This part of NOWWW is growing."}</h2><p>{q || priceFilter ? "Try another search or clear the filters to explore more options." : "No " + where.toLowerCase() + " offerings are listed yet. Noah can help you work out a next step; provider availability must be confirmed."}</p><div className="category-empty-actions">{(q || priceFilter || subcategory) && <button type="button" className="action-secondary" onClick={() => update({ q: null, price: null, sub: null, shown: null }, true)}>Clear filters</button>}<Link className="action-secondary" href="/onboard/merchant">List your business</Link></div></div>}
    </section>}
    {!talking && <AskNoahRow title={q ? "Ask Noah about “" + q + "”" : "Bring the need. Work out the details."} detail={"Continue with " + where.toLowerCase() + " in mind"} disabled={noah.loading} onAsk={() => ask(q || "I need " + where.toLowerCase() + ". What are my options?")} />}
    {announcement && <p role="status" className="basket-feedback">{announcement} <Link href="/order?type=GROCERY">Review basket</Link></p>}
    <BasketBar />
  </main></AppShell>;
}
