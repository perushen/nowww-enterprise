import Link from "next/link";
import {
  ArrowRight,
  Car,
  Store,
  Users,
  ShieldCheck,
  Brain,
  MapPinned,
  Wine,
  Leaf,
  Shirt,
  Heart,
  Pill,
  Wallet,
  ShoppingBag,
  Package,
  Hotel,
  Plane,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { AiCommand } from "@/components/home/ai-command";
import { ServicePillars } from "@/components/home/service-pillars";
import { PromoStrip } from "@/components/home/promo-strip";
import { ProductFrame } from "@/components/home/product-frame";
import { Logo, LogoLockup } from "@/components/site/logo";
import { AuroraBg } from "@/components/wow/aurora-bg";
import { LiveFeed } from "@/components/wow/live-feed";
import { Reveal, RevealItem, RevealStagger } from "@/components/wow/reveal";
import { NetworkPulse } from "@/components/wow/network-pulse";
import { SpotlightCard } from "@/components/wow/spotlight-card";

export default function HomePage() {
  return (
    <AppShell>
      {/* Hero */}
      <section className="relative overflow-hidden pb-12 pt-6 sm:pb-16 sm:pt-10 lg:pb-20 lg:pt-12">
        <AuroraBg />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/35 to-transparent"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 top-24 h-72 w-72 rounded-full bg-primary/[0.07] blur-[100px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 bottom-0 h-64 w-64 rounded-full bg-sky-500/[0.06] blur-[90px]"
        />

        <div className="container-app relative">
          <div className="grid items-center gap-10 md:grid-cols-[1.15fr_0.85fr] lg:gap-14">
            <div className="fade-up order-1 text-center md:text-left">
              <div className="mb-5 flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
                  </span>
                  Live in KZN
                </span>
                <span className="age-badge">18+ liquor & cannabis</span>
              </div>

              <div className="mb-4 flex justify-center md:hidden">
                <Logo height={36} href="/" />
              </div>

              <h1 className="type-display mx-auto max-w-xl text-balance text-white md:mx-0">
                Anything.
                <br />
                Anytime.
                <br />
                <span className="gradient-text">Anywhere in SA.</span>
              </h1>

              <p className="type-body mx-auto mt-5 max-w-md md:mx-0">
                Rides, food, liquor, cannabis, beauty and parcels - one network
                for how South Africa moves. Noah is your personal concierge.
              </p>

              <div className="mt-7 sm:mt-8">
                <AiCommand />
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3 md:justify-start">
                <Link
                  href="/order"
                  className="btn-shimmer inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
                >
                  Order now
                </Link>
                <Link
                  href="/join"
                  className="inline-flex h-11 items-center rounded-full border border-white/12 px-6 text-sm font-semibold transition hover:bg-white/5"
                >
                  Join as General or merchant
                </Link>
              </div>

              <div className="mt-7 flex justify-center md:justify-start sm:mt-8">
                <LiveFeed className="w-full max-w-md md:max-w-none" />
              </div>
            </div>

            <div className="fade-up-delay order-2 mx-auto w-full max-w-[260px] lg:max-w-[300px]">
              <div className="hidden md:block">
                <ProductFrame />
              </div>
            </div>
          </div>

          {/* Trust strip - under hero */}
          <Reveal className="mt-12 border-t border-white/[0.06] pt-8 sm:mt-14">
            <p className="mb-4 text-center text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-600">
              Infrastructure behind every order
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-2 sm:gap-x-10">
              {["Noah", "Mapbox", "Stripe", "Ozow", "Supabase", "Neon"].map(
                (name) => (
                  <span
                    key={name}
                    className="text-sm font-semibold tracking-tight text-zinc-500 transition hover:text-zinc-300"
                  >
                    {name}
                  </span>
                ),
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* Offers */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-6 flex items-end justify-between gap-3">
            <div>
              <h2 className="type-title">Offers near you</h2>
              <p className="mt-1 max-w-md text-sm text-zinc-500">
                Food, liquor, cannabis and rides - personalised for your city.
              </p>
            </div>
            <Link
              href="/offers"
              className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              View all
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>
          <Reveal delay={0.06}>
            <PromoStrip />
          </Reveal>
        </div>
      </section>

      {/* Full offerings grid - aligned with nowww.co.za */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-8 max-w-xl">
            <h2 className="type-title">Everything on nowww</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-500">
              The full suite from nowww.co.za - mobility, meals, licensed goods,
              fashion, care, parcels, stay and fly. Merchant verticals show
              onboarded stores; empty categories invite you to list a business.
            </p>
          </Reveal>

          <Reveal className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[
              {
                href: "/ride",
                title: "Rides",
                body: "Go anywhere - airport, taxi, school runs.",
                icon: Car,
                tone: "bg-sky-400/15 text-sky-300",
              },
              {
                href: "/feed",
                title: "Feed",
                body: "Food, groceries, braai and coffee.",
                icon: ShoppingBag,
                tone: "bg-lime-400/15 text-lime-300",
                merchant: true,
                vertical: "GROCERY",
              },
              {
                href: "/category/liquor",
                title: "Liquor",
                body: "Wine, spirits, beer, ice & mixers.",
                icon: Wine,
                tone: "bg-amber-400/15 text-amber-300",
                age: true,
                merchant: true,
                vertical: "LIQUOR",
              },
              {
                href: "/category/cannabis",
                title: "Cannabis",
                body: "Flower, edibles, vapes - licensed 18+.",
                icon: Leaf,
                tone: "bg-primary/12 text-primary",
                age: true,
                merchant: true,
                vertical: "CANNABIS",
              },
              {
                href: "/category/fashion",
                title: "Fashion",
                body: "Apparel, sneakers and streetwear.",
                icon: Shirt,
                tone: "bg-fuchsia-400/15 text-fuchsia-300",
                merchant: true,
                vertical: "FASHION",
              },
              {
                href: "/category/beauty",
                title: "Beauty",
                body: "Skincare, makeup and fragrance.",
                icon: Heart,
                tone: "bg-rose-400/15 text-rose-300",
                merchant: true,
                vertical: "BEAUTY",
              },
              {
                href: "/category/pharmacy",
                title: "Pharma",
                body: "Scripts, OTC, vitamins and wellness.",
                icon: Pill,
                tone: "bg-sky-400/15 text-sky-300",
                merchant: true,
                vertical: "PHARMACY",
              },
              {
                href: "/category/delivery",
                title: "Delivery & errands",
                body: "Parcels, collect, buy & bring.",
                icon: Package,
                tone: "bg-zinc-400/15 text-zinc-300",
                merchant: true,
                vertical: "DELIVERY",
              },
              {
                href: "/category/grocery",
                title: "Groceries",
                body: "Essentials and weekly stock-ups.",
                icon: ShoppingBag,
                tone: "bg-lime-400/15 text-lime-200",
                merchant: true,
                vertical: "GROCERY",
              },
              {
                href: "/order?type=HOTEL",
                title: "Stay",
                body: "Hotels and short stays.",
                icon: Hotel,
                tone: "bg-violet-400/15 text-violet-300",
              },
              {
                href: "/order?type=FLIGHT",
                title: "Fly",
                body: "Domestic SA flights.",
                icon: Plane,
                tone: "bg-cyan-400/15 text-cyan-300",
              },
              {
                href: "/agent",
                title: "Noah",
                body: "Personal concierge - multi-service in one ask.",
                icon: Sparkles,
                tone: "bg-primary/12 text-primary",
              },
            ].map(({ href, title, body, icon: Icon, tone, age, merchant, vertical }) => (
              <div
                key={href + title}
                className="surface-panel flex flex-col gap-3 p-5 sm:p-6"
              >
                <Link
                  href={href}
                  className="group flex items-center gap-4 transition"
                >
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone}`}
                  >
                    <Icon className="h-6 w-6" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold tracking-tight">{title}</h3>
                      {age && <span className="age-badge">18+</span>}
                    </div>
                    <p className="mt-1 text-sm text-zinc-500">{body}</p>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
                {merchant && vertical && (
                  <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                    <Link
                      href={`/onboard/merchant?vertical=${vertical}`}
                      className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-[11px] font-semibold text-black transition hover:bg-[#33ffb2]"
                    >
                      Onboard now
                    </Link>
                    <Link
                      href={`/onboard/merchant?vertical=${vertical}`}
                      className="inline-flex h-8 items-center rounded-full border border-white/15 px-3 text-[11px] font-semibold text-zinc-300 transition hover:border-primary/40 hover:text-primary"
                    >
                      List your business
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </Reveal>
        </div>
      </section>

      {/* Pillars */}
      <section className="section-divider section-y">
        <div className="container-app">
          <ServicePillars />
        </div>
      </section>

      {/* Why nowww - bento with varied spans */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-8 max-w-xl">
            <h2 className="type-title">
              Built like infrastructure.
              <span className="text-primary"> Feels effortless.</span>
            </h2>
          </Reveal>

          <RevealStagger className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Brain,
                title: "One prompt, many services",
                body: "Noah plans multi-step jobs across rides, food, liquor and more.",
              },
              {
                icon: MapPinned,
                title: "Live maps that move with you",
                body: "Mapbox tracking from request to door - Generals pin in real time.",
              },
              {
                icon: ShieldCheck,
                title: "Age-gated, done properly",
                body: "Liquor and cannabis only after 18+ ID check on delivery.",
              },
              {
                icon: Wallet,
                title: "SA-ready checkout",
                body: "Stripe cards and Ozow Instant EFT in the same payment flow.",
                className: "sm:col-span-2 lg:col-span-3",
              },
            ].map(({ icon: Icon, title, body, className }) => (
              <RevealItem key={title} className={className}>
                <SpotlightCard className="h-full p-5 sm:p-6 lg:p-7">
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
                    {body}
                  </p>
                </SpotlightCard>
              </RevealItem>
            ))}
          </RevealStagger>
        </div>
      </section>

      {/* Network + partners */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-8">
            <h2 className="type-title">Built with the people who move SA</h2>
            <p className="mt-2 max-w-lg text-sm text-zinc-500">
              Customers order. Generals deliver. Merchants supply. One network
              that compounds.
            </p>
          </Reveal>
          <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <Reveal>
              <NetworkPulse className="h-full min-h-[240px] sm:min-h-[300px]" />
            </Reveal>
            <RevealStagger className="grid gap-3">
              {[
                {
                  href: "/onboard/customer",
                  title: "Customers",
                  body: "Book, pay and track with Noah as your concierge and live maps.",
                  icon: Users,
                  cta: "Start ordering",
                },
                {
                  href: "/onboard/driver",
                  title: "Generals",
                  body: "Go online, claim jobs and earn on your schedule.",
                  icon: Car,
                  cta: "Become a General",
                },
                {
                  href: "/onboard/merchant",
                  title: "Merchants",
                  body: "List products including licensed liquor and cannabis.",
                  icon: Store,
                  cta: "Partner with nowww",
                },
              ].map(({ href, title, body, icon: Icon, cta }) => (
                <RevealItem key={href}>
                  <Link href={href} className="block">
                    <SpotlightCard className="p-4 transition hover:-translate-y-0.5 sm:p-5">
                      <div className="flex items-start gap-4">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                          <Icon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-lg font-bold tracking-tight">
                            {title}
                          </h3>
                          <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                            {body}
                          </p>
                          <p className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                            {cta}
                            <ArrowRight className="h-4 w-4" />
                          </p>
                        </div>
                      </div>
                    </SpotlightCard>
                  </Link>
                </RevealItem>
              ))}
            </RevealStagger>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="relative overflow-hidden rounded-[1.75rem] border border-primary/20 bg-gradient-to-b from-primary/[0.14] via-primary/[0.04] to-transparent px-6 py-14 text-center sm:rounded-[2rem] sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-0 h-40 w-[70%] -translate-x-1/2 rounded-full bg-primary/20 blur-[80px]"
            />
            <div className="relative">
              <LogoLockup className="mb-6" />
              <h2 className="type-display text-[1.75rem] sm:text-4xl">
                Your city, one network.
              </h2>
              <p className="type-body mx-auto mt-4 max-w-md">
                Press{" "}
                <kbd className="rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 font-mono text-xs text-primary">
                  ⌘K
                </kbd>{" "}
                to jump anywhere, or start with a single order.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  href="/order"
                  className="btn-shimmer inline-flex h-12 items-center rounded-full bg-primary px-7 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
                >
                  Order now
                </Link>
                <Link
                  href="/join"
                  className="inline-flex h-12 items-center rounded-full border border-white/12 px-7 text-sm font-semibold transition hover:bg-white/5"
                >
                  Open portals
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <footer className="section-divider px-4 pb-10 pt-10 sm:px-7 sm:pb-12 sm:pt-12">
        <div className="container-app grid gap-8 sm:grid-cols-2 sm:gap-10 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo height={28} />
            <p className="mt-3 max-w-xs text-sm text-zinc-500">
              The everything app for South Africa. Age-gated liquor and cannabis
              delivery where licensed.
            </p>
          </div>
          {[
            {
              title: "Services",
              links: [
                { href: "/ride", label: "Rides" },
                { href: "/feed", label: "Food & groceries" },
                { href: "/category/liquor", label: "Liquor (18+)" },
                { href: "/category/cannabis", label: "Cannabis (18+)" },
                { href: "/category/fashion", label: "Fashion" },
                { href: "/category/beauty", label: "Beauty" },
                { href: "/category/pharmacy", label: "Pharmacy" },
                { href: "/category/delivery", label: "Delivery & errands" },
                { href: "/order?type=HOTEL", label: "Stay" },
                { href: "/order?type=FLIGHT", label: "Fly" },
                { href: "/agent", label: "Noah" },
                { href: "/offers", label: "Offers" },
              ],
            },
            {
              title: "Partners",
              links: [
                { href: "/onboard/driver", label: "Become a General" },
                { href: "/onboard/merchant", label: "Sell on nowww" },
                { href: "/admin", label: "Enterprise" },
              ],
            },
            {
              title: "Company",
              links: [
                { href: "/join", label: "Join" },
                {
                  href: "https://www.nowww.co.za",
                  label: "nowww.co.za",
                  external: true,
                },
              ],
            },
          ].map((col) => (
            <div key={col.title}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
                {col.title}
              </p>
              <ul className="mt-3 space-y-2.5 text-sm text-zinc-400">
                {col.links.map((l) => (
                  <li key={l.href}>
                    {"external" in l && l.external ? (
                      <a
                        href={l.href}
                        className="transition hover:text-primary"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {l.label}
                      </a>
                    ) : (
                      <Link
                        href={l.href}
                        className="transition hover:text-primary"
                      >
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="container-app mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/[0.05] pt-6 text-center text-xs text-zinc-600 sm:flex-row sm:text-left">
          <span>© {new Date().getFullYear()} nowww. All rights reserved.</span>
          <span className="text-zinc-700">
            Please drink and consume responsibly. 18+ only.
          </span>
        </div>
      </footer>
    </AppShell>
  );
}
