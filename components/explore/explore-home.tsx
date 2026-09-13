"use client";
import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { LayoutGrid, Search, X } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { useNoah } from "@/components/agent/use-noah";
import { detectSafety } from "@/lib/safety";
import { CATEGORIES, categoryById } from "@/lib/explore/taxonomy";
import { shortcutsNow } from "@/lib/explore/moment";
import { MISSIONS, NEEDS, type Mission } from "@/lib/explore/missions";
import {
  categoriesNamed,
  closestOf,
  countByCategory,
  merchantsInCategory,
  merchantsNamed,
  problemFor,
  relevanceFor,
  searchProducts,
  type ExploreMerchant,
} from "@/lib/explore/match";
import { ExploreIcon } from "@/components/explore/icon";
import { MerchantObject } from "@/components/explore/merchant-object";
import { ProductObject } from "@/components/explore/product-object";
import { BasketBar } from "@/components/explore/basket-bar";
import { ExploreNoah } from "@/components/explore/explore-noah";
import { useExploreData, type ExploreData } from "@/components/explore/use-explore-data";
import {
  AskNoahRow,
  categoryHref,
  LoadState,
  OfficialHelp,
  PlaceLine,
  PlacePrompt,
  scrollBehavior,
  useAddToBasket,
} from "@/components/explore/explore-parts";

/**
 * Explore: the way into everything NOWWW can do.
 *
 * Search comes first, because most people arrive knowing roughly what they
 * want, and one box answers a product ("milk"), a store, a category ("coffee")
 * or a problem ("my car won't start"). Below it: five places to start, chosen by
 * the time of day, with the full category map one press away; plain-words "I
 * need…" entry points; what delivers to you; and plans that cross several
 * stores. Noah opens in place, knowing what the customer was doing.
 */

const noSubscription = () => () => {};
const minuteKey = () => String(Math.floor(Date.now() / 60_000));
const serverKey = () => "";
const HOME_CONTEXT = "The customer is on the NOWWW Explore page.";

/** Pictures first, so a preview reads at a glance. */
function previewOf(merchant: ExploreMerchant) {
  return [...merchant.products].sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl))).slice(0, 6);
}

function categoryStatus(categoryId: string, data: ExploreData, counts: Record<string, number>) {
  const category = categoryById(categoryId);
  if (category?.journeys) return { text: "Book now", live: true };
  if (category?.kind === "urgent") return { text: "Emergency numbers", live: true };
  if (data.needsPlace || data.loading || data.error) return { text: "", live: false };
  const n = counts[categoryId] ?? 0;
  return n ? { text: n + (n === 1 ? " store" : " stores"), live: true } : { text: "Not listed yet", live: false };
}

export function ExploreHome() {
  const data = useExploreData();
  const { add, announcement } = useAddToBasket();
  const [query, setQuery] = useState("");
  const [allOpen, setAllOpen] = useState(false);
  const noah = useNoah({ city: data.place?.label });
  const noahPanel = useRef<HTMLElement>(null);
  const momentKey = useSyncExternalStore(noSubscription, minuteKey, serverKey);
  const shortcuts = momentKey ? shortcutsNow(new Date(Number(momentKey) * 60_000)).shortcuts : [];

  const q = query.trim();
  const merchants = data.merchants;
  const counts = useMemo(() => countByCategory(merchants), [merchants]);
  const closest = useMemo(() => closestOf(merchants), [merchants]);
  const hits = useMemo(() => (q ? searchProducts(merchants, q) : []), [merchants, q]);
  const stores = useMemo(() => (q ? merchantsNamed(merchants, q) : []), [merchants, q]);
  const named = useMemo(() => (q ? categoriesNamed(q) : []), [q]);
  const problem = q ? problemFor(q) : null;
  const problemCategory = problem ? categoryById(problem.categoryId) : null;
  const danger = q ? detectSafety(q) : null;
  const talking = noah.messages.length > 0 || noah.loading;
  const ready = !data.needsPlace && !data.changing && !data.loading && !data.error;

  function ask(text: string, context = HOME_CONTEXT) {
    const value = text.trim();
    if (!value || noah.loading) return;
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
          </div>
          <PlaceLine data={data} />
        </header>

        <form
          role="search"
          className="explore-search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q && !hits.length && !stores.length) ask(q);
          }}
        >
          <label>
            <Search size={19} aria-hidden />
            <span className="sr-only">Search products, stores and categories, or describe a problem</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search products or a problem"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={200}
            />
            {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
          </label>
        </form>

        {talking && <ExploreNoah noah={noah} context={HOME_CONTEXT} panelRef={noahPanel} />}

        {q ? (
          <div className="search-results">
            {danger && <OfficialHelp />}

            {problem && problemCategory && (
              <section className="problem-card" aria-labelledby="problem-title">
                <h2 id="problem-title">{problem.label}</h2>
                <p>Here is where NOWWW can help with that.</p>
                <div className="need-rail">
                  {problem.subcategoryIds.map((id) => {
                    const sub = problemCategory.subcategories.find((s) => s.id === id);
                    return sub ? (
                      <Link key={id} className="need-chip" href={categoryHref(problemCategory.id, id)}>
                        <ExploreIcon name={sub.icon} size={16} />
                        {sub.label}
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
                    <Link key={hit.categoryId + (hit.subcategoryId ?? "")} className="need-chip" href={categoryHref(hit.categoryId, hit.subcategoryId)}>
                      <ExploreIcon name={hit.icon} size={16} />
                      {hit.label}
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {data.needsPlace || data.changing ? (
              <PlacePrompt data={data} />
            ) : !ready ? (
              <LoadState data={data} />
            ) : (
              <>
                {hits.length > 0 && (
                  <section className="search-group" aria-labelledby="products-title">
                    <h2 id="products-title">Products · {hits.length}</h2>
                    <ul className="product-objects">
                      {hits.map((hit) => (
                        <ProductObject key={hit.merchant.id + hit.product.id} product={hit.product} merchant={hit.merchant} onAdd={() => add(hit.product, hit.merchant)} />
                      ))}
                    </ul>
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
                  <p className="search-empty">Nothing {data.located ? "that delivers to you" : "listed"} matches “{q}”.</p>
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
            <section aria-labelledby="for-now-title">
              <div className="explore-section-title"><h2 id="for-now-title">For right now</h2></div>
              <div className="explore-shortcuts">
                {shortcuts.map((s) => (
                  <Link key={s.label} className="explore-tile" href={categoryHref(s.categoryId, s.subcategoryId)}>
                    <span className="explore-tile-icon"><ExploreIcon name={s.icon} size={22} /></span>
                    {s.label}
                  </Link>
                ))}
                {momentKey && (
                  <button type="button" className="explore-tile" aria-expanded={allOpen} aria-controls="all-categories" onClick={() => setAllOpen(!allOpen)}>
                    <span className="explore-tile-icon"><LayoutGrid size={22} aria-hidden /></span>
                    {allOpen ? "Fewer" : "More"}
                  </button>
                )}
              </div>
              {allOpen && (
                <nav id="all-categories" className="explore-all" aria-label="All categories">
                  {CATEGORIES.map((c) => {
                    const status = categoryStatus(c.id, data, counts);
                    return (
                      <Link key={c.id} className="explore-category" href={categoryHref(c.id)}>
                        <span className="explore-tile-icon"><ExploreIcon name={c.icon} size={20} /></span>
                        <span>
                          <strong>{c.label}</strong>
                          <small>{c.blurb}</small>
                        </span>
                        {status.text && <span className={"count" + (status.live ? " is-live" : "")}>{status.text}</span>}
                      </Link>
                    );
                  })}
                </nav>
              )}
            </section>

            <section aria-labelledby="need-title">
              <div className="explore-section-title"><h2 id="need-title">I need…</h2></div>
              <div className="need-rail">
                {NEEDS.map((need) => (
                  <Link key={need.id} className="need-chip" href={categoryHref(need.categoryId, need.subcategoryId)}>
                    <ExploreIcon name={need.icon} size={16} />
                    {need.label}
                  </Link>
                ))}
              </div>
            </section>

            <section aria-labelledby="near-title">
              <div className="explore-section-title">
                <h2 id="near-title">{data.browseAll ? "Every store" : "Delivers to you"}</h2>
                {ready && <span>{merchants.length} {merchants.length === 1 ? "store" : "stores"}</span>}
              </div>
              {data.needsPlace || data.changing ? (
                <PlacePrompt data={data} />
              ) : !ready ? (
                <LoadState data={data} />
              ) : merchants.length ? (
                <div className="merchant-objects">
                  {merchants.map((m, i) => (
                    <MerchantObject
                      key={m.id}
                      hero={i === 0 && Boolean(m.featured)}
                      merchant={m}
                      kind="commerce"
                      reason={relevanceFor(m, { closestId: closest })}
                      preview={previewOf(m)}
                      onAdd={add}
                    />
                  ))}
                </div>
              ) : (
                <div className="category-empty">
                  <h2>{data.located && data.place ? "Nothing delivers to " + data.place.label + " yet." : "No stores are listed yet."}</h2>
                  <p>We only show stores that can deliver to you. Try another address, or ask Noah what else is possible.</p>
                  <div className="category-empty-actions">
                    <button type="button" className="action-secondary" onClick={() => data.setChanging(true)}>Change address</button>
                    {!data.browseAll && <button type="button" className="action-secondary" onClick={data.browseEverything}>Browse every store</button>}
                  </div>
                </div>
              )}
            </section>

            <section aria-labelledby="plans-title">
              <div className="explore-section-title">
                <h2 id="plans-title">Plans that cross stores</h2>
                <span>Noah puts them together</span>
              </div>
              <div className="mission-grid">
                {MISSIONS.map((mission) => (
                  <MissionCard
                    key={mission.id}
                    mission={mission}
                    data={data}
                    disabled={noah.loading}
                    onPlan={() => ask(mission.prompt, "The customer chose the “" + mission.title + "” plan on the NOWWW Explore page.")}
                  />
                ))}
              </div>
            </section>
          </>
        )}

        <p role="status" className="sr-only">{announcement}</p>
        <BasketBar />
      </main>
    </AppShell>
  );
}

/**
 * A goal that needs several kinds of business.
 *
 * Each step says whether NOWWW can actually supply it where the customer is, so
 * a braai plan does not imply a butcher that is not listed. Noah is then asked
 * for the whole goal and works with what exists.
 */
function MissionCard({ mission, data, onPlan, disabled }: { mission: Mission; data: ExploreData; onPlan: () => void; disabled: boolean }) {
  const known = !data.needsPlace && !data.changing && !data.loading && !data.error;
  return (
    <article className="mission-card" aria-labelledby={"mission-" + mission.id}>
      <span className="explore-tile-icon"><ExploreIcon name={mission.icon} size={22} /></span>
      <h3 id={"mission-" + mission.id}>{mission.title}</h3>
      <p>{mission.blurb}</p>
      <ul className="mission-steps">
        {mission.steps.map((step) => {
          const direct = Boolean(categoryById(step.categoryId)?.journeys);
          const n = known && !direct ? merchantsInCategory(data.merchants, step.categoryId, step.subcategoryId).length : 0;
          return (
            <li key={step.label} className={known && (direct || n > 0) ? "is-live" : undefined}>
              {step.label}
              {known && <small>{direct ? "Available" : n ? n + (data.located ? " nearby" : " listed") : "Not listed yet"}</small>}
            </li>
          );
        })}
      </ul>
      <button type="button" className="action-secondary" onClick={onPlan} disabled={disabled}>Plan with Noah</button>
    </article>
  );
}
