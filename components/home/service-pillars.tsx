import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Car,
  ClipboardList,
  Coffee,
  Cookie,
  Droplets,
  Flame,
  Flower2,
  Footprints,
  GlassWater,
  Heart,
  Hotel,
  Leaf,
  ListOrdered,
  Package,
  Pill,
  Plane,
  Shirt,
  Tag,
  Utensils,
  Users,
  Wallet,
  Wind,
  Wine,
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
  wine: Wine,
  glass: GlassWater,
  beer: GlassWater,
  droplet: Droplets,
  leaf: Leaf,
  cookie: Cookie,
  wind: Wind,
  shirt: Shirt,
  footprints: Footprints,
  flower: Flower2,
  clipboard: ClipboardList,
  heart: Heart,
  activity: Activity,
};

export function ServicePillars() {
  return (
    <div className="space-y-12 sm:space-y-16 lg:space-y-20">
      {servicePillars.map((pillar, pi) => (
        <Reveal key={pillar.id} delay={pi * 0.03}>
          <section className="relative">
            <div className="mb-5 flex items-end justify-between gap-3 px-0.5 sm:mb-6">
              <h2 className="type-display">
                <span className="text-foreground">{pillar.verb} </span>
                <span className="text-primary text-glow">{pillar.adverb}</span>
              </h2>
              <Link
                href={pillar.href}
                className="mb-1 hidden shrink-0 items-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/[0.03] px-3.5 py-2 text-sm font-medium text-muted transition hover:border-primary/40 hover:text-primary sm:inline-flex"
              >
                See all
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Mobile: snap scroll · Tablet+: responsive grid */}
            <div className="flex gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] snap-x snap-mandatory sm:grid sm:grid-cols-4 sm:gap-3 sm:overflow-visible md:grid-cols-4 lg:gap-4 [&::-webkit-scrollbar]:hidden">
              {pillar.services.map((svc) => {
                const Icon = iconMap[svc.icon] ?? Package;
                const age =
                  pillar.id === "sip" ? "18+" : null;
                return (
                  <TiltTile
                    key={`${pillar.id}-${svc.label}`}
                    href={svc.href}
                    className="snap-start w-[118px] shrink-0 sm:w-auto"
                  >
                    <div className="flex h-full flex-col items-center gap-2.5 rounded-2xl border border-foreground/[0.08] bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-2.5 py-4 text-center transition duration-200 hover:border-primary/35 hover:from-primary/10 active:scale-[0.98] sm:rounded-3xl sm:px-3 sm:py-5">
                      <span className="icon-bounce relative flex h-12 w-12 items-center justify-center rounded-[1.1rem] bg-primary/12 text-primary sm:h-14 sm:w-14 sm:rounded-[1.25rem]">
                        <Icon className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={1.75} />
                        {age && (
                          <span className="absolute -right-1 -top-1 rounded-full bg-amber-400/90 px-1 py-px text-[8px] font-bold text-primary-foreground">
                            {age}
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-semibold tracking-tight text-foreground sm:text-sm">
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
