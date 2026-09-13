"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { ChevronLeft, Search, X } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { NoahMark } from "@/components/site/noah-mark";
import { useNoah } from "@/components/agent/use-noah";
import { detectSafety } from "@/lib/safety";
import { categoryById, subcategoryOf, type Category, type ListingKind } from "@/lib/explore/taxonomy";
import { closestOf, merchantsInCategory, problemFor, relevanceFor, searchProducts } from "@/lib/explore/match";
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
  PlacePrompt,
  scrollBehavior,
  useAddToBasket,
} from "@/components/explore/explore-parts";

/**
 * One category, as a place of its own rather than a filtered list.
 *
 * It speaks in the category's terms (its own search prompt, its own sections),
 * says plainly what is regulated, keeps official emergency services apart from
 * anything commercial, and leads to a real journey where the category is a
 * capability rather than a shop. When nothing is listed it says so and offers
 * Noah, instead of padding the page with stores that cannot help.
 */

const EMPTY_ADVICE: Record<ListingKind, string> = {
  commerce: "We only list stores that can deliver to you. Noah can suggest what to do in the meantime.",
  service: "Providers for this are not on NOWWW near you yet. Noah can suggest what to look for and what to ask before you book.",
  location: "Nothing here can be booked through NOWWW yet. Noah can still suggest options for you to consider.",
  urgent: "In an emergency, use the official numbers above. They are free and answer directly.",
};

export function CategoryView({ categoryId, initialSub }: { categoryId: string; initialSub: string | null }) {
  const category = categoryById(categoryId) as Category;
  const data = useExploreData();
  const { add, announcement } = useAddToBasket();
  const [sub, setSub] = useState<string | null>(initialSub);
  const [query, setQuery] = useState("");
  const noah = useNoah({ city: data.place?.label });
  const noahPanel = useRef<HTMLElement>(null);

  const subcategory = subcategoryOf(category, sub);
  const where = subcategory ? subcategory.label : category.label;
  const context = "The customer is browsing " + category.label + (subcategory ? " / " + subcategory.label : "") + " on NOWWW Explore.";
  const q = query.trim();
  const merchants = data.merchants;
  // Left to the React Compiler to memoise; the lists are a few hundred items.
  const results = merchantsInCategory(merchants, categoryId, subcategory ? subcategory.id : null);
  const closest = closestOf(results.map((r) => r.merchant));
  const hits = q ? searchProducts(results.map((r) => ({ ...r.merchant, products: r.matches })), q, 60) : [];
  const problem = q ? problemFor(q) : null;
  const danger = q ? detectSafety(q) : null;
  const talking = noah.messages.length > 0 || noah.loading;
  const ready = !data.needsPlace && !data.changing && !data.loading && !data.error;
  const noahPrompt = "I need " + where.toLowerCase() + (data.located && data.place ? " near " + data.place.label : "") + ". What are my options?";

  function choose(id: string | null) {
    setSub(id);
    // The section is part of the address, so it survives a refresh and can be shared.
    window.history.replaceState(null, "", id ? "?sub=" + id : window.location.pathname);
  }

  function ask(text: string) {
    const value = text.trim();
    if (!value || noah.loading) return;
    void noah.send(value, { context });
    setQuery("");
    requestAnimationFrame(() => noahPanel.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
  }

  return (
    <AppShell>
      <main id="main-content" className="container-app explore-page">
        <Link href="/explore" className="category-back"><ChevronLeft size={16} aria-hidden /> Explore</Link>

        <header className={"category-hero is-" + category.kind}>
          <span className="category-hero-icon"><ExploreIcon name={category.icon} size={30} /></span>
          <div>
            <h1>{category.label}</h1>
            <p>{category.blurb}</p>
          </div>
        </header>
        <PlaceLine data={data} />

        {category.kind === "urgent" && <OfficialHelp />}
        {category.notice && <p role="note" className="category-notice">{category.notice}</p>}
        {category.journeys && (
          <div className="category-journeys">
            {category.journeys.map((journey) => (
              <Link key={journey.href} className="action-primary" href={journey.href}>
                <ExploreIcon name={journey.icon} size={17} /> {journey.label}
              </Link>
            ))}
          </div>
        )}

        <form
          role="search"
          className="explore-search is-static"
          onSubmit={(e) => {
            e.preventDefault();
            if (q && !hits.length) ask(q);
          }}
        >
          <label>
            <Search size={19} aria-hidden />
            <span className="sr-only">Search {category.label}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={category.searchPlaceholder}
              enterKeyHint="search"
              autoComplete="off"
              maxLength={200}
            />
            {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
          </label>
        </form>

        <nav className="aisle-chips" aria-label={category.label + " sections"}>
          <button type="button" aria-pressed={!subcategory} onClick={() => choose(null)}>All</button>
          {category.subcategories.map((s) => (
            <button type="button" key={s.id} aria-pressed={subcategory?.id === s.id} onClick={() => choose(s.id)}>
              <ExploreIcon name={s.icon} size={15} /> {s.label}
            </button>
          ))}
        </nav>

        {talking && <ExploreNoah noah={noah} context={context} panelRef={noahPanel} />}

        {danger && category.kind !== "urgent" && <OfficialHelp />}

        {problem && (
          <section className="problem-card" aria-labelledby="problem-title">
            <h2 id="problem-title">{problem.label}</h2>
            <p>Here is where NOWWW can help with that.</p>
            <div className="need-rail">
              {problem.subcategoryIds.map((id) => {
                const target = categoryById(problem.categoryId);
                const s = target ? subcategoryOf(target, id) : null;
                if (!s) return null;
                return problem.categoryId === category.id ? (
                  <button type="button" key={id} className="need-chip" aria-pressed={sub === id} onClick={() => { setQuery(""); choose(id); }}>
                    <ExploreIcon name={s.icon} size={16} />
                    {s.label}
                  </button>
                ) : (
                  <Link key={id} className="need-chip" href={categoryHref(problem.categoryId, id)}>
                    <ExploreIcon name={s.icon} size={16} />
                    {s.label}
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {data.needsPlace || data.changing ? (
          <PlacePrompt data={data} />
        ) : !ready ? (
          <LoadState data={data} />
        ) : q ? (
          hits.length ? (
            <section className="search-group" aria-labelledby="category-products-title">
              <h2 id="category-products-title">Products · {hits.length}</h2>
              <ul className="product-objects">
                {hits.map((hit) => (
                  <ProductObject key={hit.merchant.id + hit.product.id} product={hit.product} merchant={hit.merchant} onAdd={() => add(hit.product, hit.merchant)} />
                ))}
              </ul>
            </section>
          ) : (
            <p className="search-empty">Nothing in {where} matches “{q}”.</p>
          )
        ) : results.length ? (
          <section aria-labelledby="category-merchants-title">
            <div className="explore-section-title">
              <h2 id="category-merchants-title">
                {category.kind === "urgent" ? "Private providers" : data.located ? "Delivers to you" : "Listed on NOWWW"}
              </h2>
              <span>
                {category.kind === "urgent"
                  ? "Commercial services, not emergency response"
                  : results.length + (results.length === 1 ? " store" : " stores")}
              </span>
            </div>
            <div className="merchant-objects">
              {results.map((r, i) => (
                <MerchantObject
                  key={r.merchant.id}
                  hero={i === 0 && Boolean(r.merchant.featured)}
                  merchant={r.merchant}
                  kind={category.kind}
                  reason={relevanceFor(r.merchant, { closestId: closest, matches: r.matches.length, inWhat: where })}
                  preview={r.matches.slice(0, 8)}
                  onAdd={add}
                />
              ))}
            </div>
          </section>
        ) : category.journeys ? null : (
          <div className="category-empty">
            <span className="category-empty-icon"><ExploreIcon name={subcategory?.icon ?? category.icon} size={26} /></span>
            <h2>
              {category.kind === "urgent"
                ? "No private providers are listed yet."
                : "No " + where + (data.located && data.place ? " delivering to " + data.place.label : " on NOWWW") + " yet."}
            </h2>
            <p>{EMPTY_ADVICE[category.kind]}</p>
            <div className="category-empty-actions">
              <button type="button" className="action-primary" onClick={() => ask(noahPrompt)} disabled={noah.loading}>
                <NoahMark size={16} strokeWidth={1.6} /> Ask Noah
              </button>
              {subcategory && <button type="button" className="action-secondary" onClick={() => choose(null)}>All {category.label}</button>}
              <Link className="action-secondary" href="/onboard/merchant">List your business</Link>
            </div>
          </div>
        )}

        {ready && !talking && q && (
          <AskNoahRow title={"Ask Noah about “" + q + "”"} detail={"With " + category.label + " in mind"} onAsk={() => ask(q)} disabled={noah.loading} />
        )}
        {ready && !talking && !q && results.length > 0 && (
          <AskNoahRow title="Not sure what to choose?" detail={"Ask Noah about " + where.toLowerCase()} onAsk={() => ask(noahPrompt)} disabled={noah.loading} />
        )}

        <p role="status" className="sr-only">{announcement}</p>
        <BasketBar />
      </main>
    </AppShell>
  );
}
