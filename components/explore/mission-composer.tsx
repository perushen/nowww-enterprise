"use client";
import pilot from "@/components/site/pilot-visuals.module.css";
import { NOT_IN_PILOT } from "@/lib/pilot-discovery-scope";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MISSIONS, type Mission } from "@/lib/explore/missions";
import { categoryById } from "@/lib/explore/taxonomy";
import { merchantsInCategory } from "@/lib/explore/match";
import { ExploreIcon } from "./icon";
import { categoryHref } from "./explore-parts";
import { NoahMark } from "@/components/site/noah-mark";
import type { ExploreData } from "./use-explore-data";
export function MissionComposer({ selected, onSelect, data, onPlan, disabled }: {
  selected: string; onSelect: (id: string) => void; data: ExploreData; onPlan: (mission: Mission) => void; disabled: boolean;
}) {
  const mission = MISSIONS.find((m) => m.id === selected) ?? MISSIONS[0];
  const known = !data.loading && !data.error;
  return <section className={"mission-composer " + pilot.muted} aria-labelledby="mission-title">
    <div className="mission-intro"><span className="eyebrow">ONE NEED. A FEW GOOD NEXT STEPS.</span><h2 id="mission-title">Make a plan of it.</h2><small className={pilot.note}>{NOT_IN_PILOT}</small><p>Some things need more than one store. Start with the occasion.</p></div>
    <div className="mission-switch" aria-label="Choose a plan">{MISSIONS.map((m) => <button type="button" key={m.id} aria-pressed={mission.id === m.id} onClick={() => onSelect(m.id)}><ExploreIcon name={m.icon} size={18} raised />{m.title}</button>)}</div>
    <div className="mission-route" aria-label={mission.title + " steps"}>
      {mission.steps.map((step, i) => {
        const category = categoryById(step.categoryId);
        const matches = known ? merchantsInCategory(data.merchants, step.categoryId, step.subcategoryId) : [];
        const live = matches.filter((r) => !r.merchant.proposalOnly).length;
        const status = category?.journeys ? "Check route & quote" : data.error ? "Listings unavailable" : !known ? "Checking listings…" : live ? live + (live === 1 ? " business listed" : " businesses listed") : matches.length ? "Pilot proposals only" : "Not listed yet";
        return <Link key={step.label} href={categoryHref(step.categoryId, step.subcategoryId)} className="mission-stop"><span className="mission-stop-number">{String(i + 1).padStart(2, "0")}</span><strong>{step.label}</strong><small>{status}</small><ArrowRight size={16} aria-hidden /></Link>;
      })}
    </div>
    <div className="mission-footer"><p>Explore each step, or let Noah help you connect the details. Purchases are reviewed separately.</p><button type="button" className="action-primary" disabled={disabled} onClick={() => onPlan(mission)}><NoahMark size={17} />Plan with Noah<ArrowRight size={16} aria-hidden /></button></div>
  </section>;
}
