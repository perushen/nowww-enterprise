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
    id: "off_3",
    title: "Braai weekend 10% off",
    detail: "Bulk packs and ice included",
    service: "Feed",
    href: "/order?prompt=Order%20everything%20for%20a%20braai",
    badge: "Weekend",
  },
  {
    id: "off_4",
    title: "Pharmacy express",
    detail: "Under 45 min in major metros",
    service: "Pharmacy",
    href: "/order?type=PHARMACY",
    badge: "Fast",
  },
];

export default function OffersPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            <Tag className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Offers</h1>
            <p className="text-gray-400">Deals that stack with AI planning.</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {offers.map((o) => (
            <Link
              key={o.id}
              href={o.href}
              className="card-surface group relative overflow-hidden p-6 transition hover:border-primary/35"
            >
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-primary/10 blur-2xl transition group-hover:bg-primary/20" />
              <div className="relative">
                <div className="mb-3 flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                    <Percent className="h-3 w-3" />
                    {o.badge}
                  </span>
                  <span className="text-xs text-gray-500">{o.service}</span>
                </div>
                <h2 className="text-xl font-semibold">{o.title}</h2>
                <p className="mt-1 text-sm text-gray-400">{o.detail}</p>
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
