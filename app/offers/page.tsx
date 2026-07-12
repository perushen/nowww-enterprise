import Link from "next/link";
import { AppShell } from "@/components/site/app-shell";
import { Tag, Percent } from "lucide-react";

const offers = [
  {
    id: "off_1",
    title: "R50 off first ride",
    detail: "New users · min fare R80",
    service: "Ride",
    href: "/ride",
    badge: "New",
  },
  {
    id: "off_2",
    title: "Free delivery over R350",
    detail: "Feed orders in Umhlanga & Ballito",
    service: "Feed",
    href: "/feed",
    badge: "Today",
  },
  {
    id: "off_liquor",
    title: "15% off craft spirits",
    detail: "Licensed bottle stores · 18+ ID on delivery",
    service: "Liquor",
    href: "/order?type=LIQUOR",
    badge: "18+",
  },
  {
    id: "off_canna",
    title: "First cannabis order R40 off",
    detail: "Licensed partners only · 18+ verification",
    service: "Cannabis",
    href: "/order?type=CANNABIS",
    badge: "18+",
  },
  {
    id: "off_3",
    title: "Braai weekend 10% off",
    detail: "Bulk packs and ice included",
    service: "Feed",
    href: "/order?prompt=Order%20everything%20for%20a%20braai",
    badge: "Weekend",
  },
  {
    id: "off_4",
    title: "Pharma express",
    detail: "Scripts & OTC under 45 min in major metros",
    service: "Pharma",
    href: "/order?type=PHARMACY",
    badge: "Fast",
  },
  {
    id: "off_fashion",
    title: "R80 off fashion over R600",
    detail: "Streetwear, sneakers and accessories",
    service: "Fashion",
    href: "/order?type=FASHION",
    badge: "Style",
  },
  {
    id: "off_beauty",
    title: "Beauty restock 12% off",
    detail: "Skincare, makeup and fragrance",
    service: "Beauty",
    href: "/order?type=BEAUTY",
    badge: "Glow",
  },
];

export default function OffersPage() {
  return (
    <AppShell>
      <div className="container-app py-6 sm:py-8 lg:py-10">
        <div className="mb-6 flex items-center gap-3 sm:mb-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/15 text-primary sm:h-12 sm:w-12">
            <Tag className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div>
            <h1 className="type-title">Offers</h1>
            <p className="type-body">Deals that stack with AI planning.</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {offers.map((o) => (
            <Link
              key={o.id}
              href={o.href}
              className="card-surface group relative overflow-hidden p-5 transition hover:border-primary/35 sm:p-6"
            >
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-primary/10 blur-2xl transition group-hover:bg-primary/20" />
              <div className="relative">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span
                    className={
                      o.badge === "18+"
                        ? "age-badge"
                        : "inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-medium text-primary"
                    }
                  >
                    {o.badge !== "18+" && <Percent className="h-3 w-3" />}
                    {o.badge}
                  </span>
                  <span className="text-xs text-zinc-500">{o.service}</span>
                </div>
                <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
                  {o.title}
                </h2>
                <p className="mt-1 text-sm text-zinc-400">{o.detail}</p>
                <p className="mt-4 text-sm font-medium text-primary">
                  Claim offer →
                </p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
