"use client";
import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryCategory, NOT_IN_PILOT } from "@/lib/pilot-discovery-scope";
import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Search, X } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useNoah } from "@/components/agent/use-noah";
import { detectSafety } from "@/lib/safety";
import { categoryById } from "@/lib/explore/taxonomy";
import { shortcutsNow, subscribeExploreMoment } from "@/lib/explore/moment";
import { NEEDS } from "@/lib/explore/missions";
import {
  categoriesNamed,
  closestOf,
  merchantsNamed,
  problemFor,
  relevanceFor,
  searchProducts,
  type ExploreMerchant,
} from "@/lib/explore/match";
import { CategoryMap } from "./category-map";
import { MissionComposer } from "./mission-composer";
import { useExploreFilters } from "./use-explore-filters";
import { ExploreIcon } from "@/components/explore/icon";
import { MerchantObject } from "@/components/explore/merchant-object";
import { ProductObject } from "@/components/explore/product-object";
import { BasketBar } from "@/components/explore/basket-bar";
import { ExploreNoah } from "@/components/explore/explore-noah";
import { useExploreData } from "@/components/explore/use-explore-data";
import {
  AskNoahRow,
  categoryHref,
  LoadState,
  OfficialHelp,
  PlaceLine,
  scrollBehavior,
  useAddToBasket,
} from "@/components/explore/explore-parts";

/**
 * Explore: the way into everything NOWWW can do.
 *
 * Search comes first, because most people arrive knowing roughly what they
 * want, and one box answers a product ("milk"), a store, a category ("coffee")
 * or a problem ("my car won't start"). Below it: five places to start, chosen by
 * the time of day, with a broad category map below; plain-words "I
 * need…" entry points; businesses around you; and plans that cross several
 * stores. Noah opens in place, knowing what the customer was doing.
 */

function pilotChip(id: string) { return "need-chip" + (isPilotDiscoveryCategory(id) ? "" : " " + pilot.muted); }
function PilotChipText({label, categoryId}: {label: string; categoryId: string}) {
  return <span className={pilot.chipText}>{label}{!isPilotDiscoveryCategory(categoryId) && <small className={pilot.note}>{NOT_IN_PILOT}</small>}</span>;
}
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";
const HOME_CONTEXT = "The customer is on the NOWWW Explore page.";

/** Pictures first, so a preview reads at a glance. */
function previewOf(merchant: ExploreMerchant) {
  return [...merchant.products].sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl))).slice(0, 6);
}

export function ExploreHome() {
  const data = useExploreData();
  const { add, announcement } = useAddToBasket();
  const { params, update } = useExploreFilters();
  const query = params.get("q") ?? "";
  const setQuery = (value: string) => update({ q: value || null, shown: null });
  const allOpen = params.get("categories") === "all";
  const [visibleStores, setVisibleStores] = useState(6);
  const [activeContext, setActiveContext] = useState(HOME_CONTEXT);
  const shownProducts = Math.max(24, Math.min(1000, Number(params.get("shown")) || 24));
  const noah = useNoah({ city: data.place?.label });
  const noahPanel = useRef<HTMLElement>(null);
  const momentKey = useSyncExternalStore(subscribeExploreMoment, minuteKey, serverKey);
  const shortcuts = momentKey ? shortcutsNow(new Date(Number(momentKey) * 60_000)).shortcuts : [];

  const q = query.trim();
  const merchants = data.merchants;
  const closest = useMemo(() => closestOf(merchants), [merchants]);
  const hits = useMemo(() => (q ? searchProducts(merchants, q, 10000) : []), [merchants, q]);
  const stores = useMemo(() => (q ? merchantsNamed(merchants, q) : []), [merchants, q]);
  const named = useMemo(() => (q ? categoriesNamed(q) : []), [q]);
  const problem = q ? problemFor(q) : null;
  const problemCategory = problem ? categoryById(problem.categoryId) : null;
  const danger = q ? detectSafety(q) : null;
  const talking = noah.messages.length > 0 || noah.loading;
  const ready = !data.loading && !data.error;

  function ask(text: string, context = HOME_CONTEXT) {
    const value = text.trim();
    if (!value || noah.loading) return;
    setActiveContext(context);
    void noah.send(value, { context });
    setQuery("");
    requestAnimationFrame(() => noahPanel.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
  }

  return (
    <AppShell>
      <main id="main-content" className="container-app explore-page">
        <header className="explore-top">
          <div>
            <span className="eyebrow">EXPLORE</span>
            <h1>What do you need?</h1>
            <p className="explore-intro">Browse the marketplace. The proposed first rehearsal is limited to FreshStop Umkomaas.</p>
          </div>
          <PlaceLine data={data} />
        </header>

        <form
          role="search"
          className="explore-search"
          onSubmit={(e) => {
            e.preventDefault();
            document.getElementById("explore-results")?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
          }}
        >
          <label>
            <Search size={19} aria-hidden />
            <span className="sr-only">Search products, stores and categories, or describe a problem</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Milk, a mechanic, a ride…"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={200}
            />
            {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
          </label>
        </form>

        {talking && <ExploreNoah noah={noah} context={activeContext} panelRef={noahPanel} />}

        {q ? (
          <div className="search-results" id="explore-results">
            {danger && <OfficialHelp />}

            {problem && problemCategory && (
              <section className="problem-card" aria-labelledby="problem-title">
                <h2 id="problem-title">{problem.label}</h2>
                <p>Here is where NOWWW can help with that.</p>
                <div className="need-rail">
                  {problem.subcategoryIds.map((id) => {
                    const sub = problemCategory.subcategories.find((s) => s.id === id);
                    return sub ? (
                      <Link key={id} className={pilotChip(problemCategory.id)} href={categoryHref(problemCategory.id, id)}>
                        <ExploreIcon name={sub.icon} size={16} raised />
                        <PilotChipText label={sub.label} categoryId={problemCategory.id} />
                      </Link>
                    ) : null;
                  })}
                </div>
              </section>
            )}

            {named.length > 0 && (
              <section className="search-group" aria-labelledby="named-title">
                <h2 id="named-title">Categories</h2>
                <div className="need-rail">
                  {named.map((hit) => (
                    <Link key={hit.categoryId + (hit.subcategoryId ?? "")} className={pilotChip(hit.categoryId)} href={categoryHref(hit.categoryId, hit.subcategoryId)}>
                      <ExploreIcon name={hit.icon} size={16} raised />
                      <PilotChipText label={hit.label} categoryId={hit.categoryId} />
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {!ready ? (
              <LoadState data={data} />
            ) : (
              <>
                {hits.length > 0 && (
                  <section className="search-group" aria-labelledby="products-title">
                    <h2 id="products-title">Products · {hits.length}</h2>
                    <ul className="product-objects">
                      {hits.slice(0, shownProducts).map((hit) => (
                        <ProductObject key={hit.merchant.id + hit.product.id} product={hit.product} merchant={hit.merchant} onAdd={() => add(hit.product, hit.merchant)} />
                      ))}
                    </ul>
                    {hits.length > shownProducts && <button type="button" className="action-secondary discovery-more" onClick={() => update({ shown: String(shownProducts + 24) })}>Show more products</button>}
                  </section>
                )}
                {stores.length > 0 && (
                  <section className="search-group" aria-labelledby="stores-title">
                    <h2 id="stores-title">Stores</h2>
                    <div className="merchant-objects">
                      {stores.map((m) => (
                        <MerchantObject key={m.id} merchant={m} kind="commerce" reason={relevanceFor(m, { closestId: closest })} preview={previewOf(m)} onAdd={add} />
                      ))}
                    </div>
                  </section>
                )}
                {!hits.length && !stores.length && (
                  <p className="search-empty">Nothing listed matches “{q}”.</p>
                )}
              </>
            )}

            <AskNoahRow
              title={"Ask Noah about “" + q + "”"}
              detail="Noah can plan across stores, rides and parcels"
              onAsk={() => ask(q)}
              disabled={noah.loading}
            />
          </div>
        ) : (
          <>
            <section aria-labelledby="for-now-title" className="moment-section">
              <div className="explore-section-title"><h2 id="for-now-title">For right now</h2><span>Chosen for the time of day</span></div>
              <div className="moment-rail">{shortcuts.map((s) => <Link key={s.label} className={pilotChip(s.categoryId)} href={categoryHref(s.categoryId, s.subcategoryId)}><ExploreIcon name={s.icon} size={18} raised /><PilotChipText label={s.label} categoryId={s.categoryId} /></Link>)}</div>
            </section>
            <CategoryMap expanded={allOpen} onToggle={() => update({ categories: allOpen ? null : "all" }, true)} />
            <MissionComposer selected={params.get("mission") ?? "braai"} onSelect={(id) => update({ mission: id }, true)} data={data} disabled={noah.loading} onPlan={(mission) => ask(mission.prompt, HOME_CONTEXT + " The customer chose the " + mission.title + " plan. Treat each merchant checkout separately and confirm availability before any action.")} />

            <section aria-labelledby="need-title">
              <div className="explore-section-title"><h2 id="need-title">I need…</h2></div>
              <div className="need-rail">
                {NEEDS.map((need) => (
                  <Link key={need.id} className={pilotChip(need.categoryId)} href={categoryHref(need.categoryId, need.subcategoryId)}>
                    <ExploreIcon name={need.icon} size={16} raised />
                    <PilotChipText label={need.label} categoryId={need.categoryId} />
                  </Link>
                ))}
              </div>
            </section>

            <section aria-labelledby="near-title">
              <div className="explore-section-title">
                <h2 id="near-title">{data.browseAll ? "Meet the businesses" : "Explore around you"}</h2>
                {ready && <span>{merchants.filter((m) => !m.proposalOnly).length} listed · {merchants.filter((m) => m.proposalOnly).length} pilot proposals</span>}
              </div>
              {!ready ? (
                <LoadState data={data} />
              ) : merchants.length ? (
                <div className="merchant-objects">
                  {merchants.slice(0, visibleStores).map((m, i) => (
                    <MerchantObject
                      key={m.id}
                      hero={i === 0 && Boolean(m.featured) && !m.proposalOnly}
                      merchant={m}
                      kind="commerce"
                      reason={relevanceFor(m, { closestId: closest })}
                      preview={previewOf(m)}
                      onAdd={add}
                    />
                  ))}
                  {merchants.length > visibleStores && <button type="button" className="action-secondary" onClick={() => setVisibleStores((n) => n + 6)}>Show more businesses</button>}
                </div>
              ) : (
                <div className="category-empty">
                  <h2>{data.located && data.place ? "No businesses listed around " + data.place.label + " yet." : "No stores are listed yet."}</h2>
                  <p>No businesses match this view yet. Delivery availability is checked when you review an order.</p>
                  <div className="category-empty-actions">
                    {!data.browseAll && <button type="button" className="action-secondary" onClick={data.browseEverything}>Browse every store</button>}
                  </div>
                </div>
              )}
            </section>


          </>
        )}

        {announcement && <p role="status" className="basket-feedback">{announcement} <Link href="/order?type=GROCERY">Review basket</Link></p>}
        <BasketBar />
      </main>
    </AppShell>
  );
}
