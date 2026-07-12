import Link from "next/link";
import {
  ArrowRight,
  Car,
  Coffee,
  Flame,
  Hotel,
  ListOrdered,
  Package,
  Pill,
  Plane,
  Tag,
  Utensils,
  Users,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { servicePillars } from "@/lib/brand";
import { Reveal } from "@/components/wow/reveal";
import { TiltTile } from "@/components/wow/tilt-tile";

const iconMap: Record<string, LucideIcon> = {
  car: Car,
  plane: Plane,
  users: Users,
  utensils: Utensils,
  package: Package,
  flame: Flame,
  coffee: Coffee,
  pill: Pill,
  hotel: Hotel,
  wallet: Wallet,
  tag: Tag,
  list: ListOrdered,
  zap: Zap,
};

export function ServicePillars() {
  return (
    <div className="space-y-14 sm:space-y-20">
      {servicePillars.map((pillar, pi) => (
        <Reveal key={pillar.id} delay={pi * 0.04}>
          <section className="relative">
            <div className="mb-6 flex items-end justify-between gap-4 px-1">
              <div>
                <h2 className="text-4xl font-bold tracking-tighter sm:text-5xl md:text-6xl">
                  <span className="text-white">{pillar.verb} </span>
                  <span className="text-primary text-glow">{pillar.adverb}</span>
                </h2>
              </div>
              <Link
                href={pillar.href}
                className="mb-1 hidden shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-sm font-medium text-zinc-300 transition hover:border-primary/40 hover:text-primary sm:inline-flex"
              >
                See all
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="flex gap-3 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] snap-x snap-mandatory [&::-webkit-scrollbar]:hidden">
              {pillar.services.map((svc) => {
                const Icon = iconMap[svc.icon] ?? Package;
                return (
                  <TiltTile
                    key={`${pillar.id}-${svc.label}`}
                    href={svc.href}
                    className="snap-start w-[132px] shrink-0 sm:w-[148px]"
                  >
                    <div className="flex flex-col items-center gap-3 rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-3 py-5 text-center transition duration-200 hover:border-primary/35 hover:from-primary/10 active:scale-[0.98]">
                      <span className="icon-bounce flex h-14 w-14 items-center justify-center rounded-[1.25rem] bg-primary/12 text-primary transition group-hover:bg-primary group-hover:text-black">
                        <Icon className="h-6 w-6" strokeWidth={1.75} />
                      </span>
                      <span className="text-sm font-semibold tracking-tight text-white">
                        {svc.label}
                      </span>
                    </div>
                  </TiltTile>
                );
              })}
            </div>
          </section>
        </Reveal>
      ))}
    </div>
  );
}
