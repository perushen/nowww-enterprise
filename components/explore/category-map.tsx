"use client";
import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryCategory, NOT_IN_PILOT, PILOT_GROCERY_NOTE } from "@/lib/pilot-discovery-scope";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { CATEGORIES } from "@/lib/explore/taxonomy";
import { ExploreSculptedIcon } from "./icon";
import { categoryHref } from "./explore-parts";

const FIRST = ["food-drink", "grocery", "fresh-produce", "automotive", "pharmacy", "health", "services", "mobility"];
export function CategoryMap({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  const ordered = [...CATEGORIES].sort((a, b) => {
    const ai = FIRST.indexOf(a.id), bi = FIRST.indexOf(b.id);
    return (ai < 0 ? 100 : ai) - (bi < 0 ? 100 : bi);
  });
  return <section aria-labelledby="category-map-title" className="category-map-section">
    <div className="explore-section-title"><h2 id="category-map-title">Your everyday. And beyond.</h2><span>{CATEGORIES.length} ways in</span></div>
    <nav id="category-map" className="category-map" aria-label="Explore categories">
      {(expanded ? ordered : ordered.slice(0, 8)).map((c) => <Link key={c.id} href={categoryHref(c.id)} className={"category-door" + (isPilotDiscoveryCategory(c.id) ? "" : " " + pilot.muted)} data-category={c.id}>
        <span className="category-door-copy"><strong>{c.label}</strong><small>{c.blurb}</small><span className={pilot.tileNote}>{isPilotDiscoveryCategory(c.id) ? PILOT_GROCERY_NOTE : NOT_IN_PILOT}</span></span>
        <span className="category-door-art"><ExploreSculptedIcon name={c.icon} categoryId={c.id} /></span>
        <ArrowUpRight className="category-door-arrow" size={14} aria-hidden />
      </Link>)}
    </nav>
    <button type="button" className="category-map-toggle" aria-controls="category-map" aria-expanded={expanded} onClick={onToggle}>{expanded ? "Show essentials" : "All categories · beauty, fashion, travel & more"}<ChevronDown size={16} aria-hidden /></button>
  </section>;
}
