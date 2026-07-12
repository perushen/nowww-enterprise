import Link from "next/link";
import {
  ArrowRight,
  Car,
  Store,
  Users,
  ShieldCheck,
  Brain,
  Zap,
  MapPinned,
  Wine,
  Leaf,
  Shirt,
  Heart,
  Pill,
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
import { CountUp } from "@/components/wow/count-up";
import { NetworkPulse } from "@/components/wow/network-pulse";
import { SpotlightCard } from "@/components/wow/spotlight-card";

const stack = ["Grok", "Mapbox", "Stripe", "Ozow", "Supabase", "Neon"];

export default function HomePage() {
  return (
    <AppShell>
      {/* Hero - restructured for mobile / tablet / desktop */}
      <section className="relative overflow-hidden pb-10 pt-4 sm:pb-14 sm:pt-8 lg:pb-16 lg:pt-10">
        <AuroraBg />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent"
        />

        <div className="container-app relative">
          <div className="grid items-center gap-8 md:grid-cols-[1.05fr_0.95fr] md:gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:gap-12">
            {/* Copy column */}
            <div className="fade-up order-1 text-center md:text-left">
              <div className="mb-4 flex flex-wrap items-center justify-center gap-2 md:justify-start sm:mb-5">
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
                The everything app
                <br />
                <span className="gradient-text">for South Africa</span>
              </h1>

              <p className="type-body mx-auto mt-4 max-w-md md:mx-0 md:mt-5">
                Rides, food, liquor, cannabis, deliveries and pay - one network.
                Ask once. nowww orchestrates the rest.
              </p>

              <div className="mt-6 sm:mt-8">
                <AiCommand />
              </div>

              <div className="mt-6 flex justify-center md:justify-start sm:mt-8">
                <LiveFeed className="w-full max-w-md md:max-w-none" />
              </div>
            </div>

            {/* Product frame - tablet+ */}
            <div className="fade-up-delay order-2 mx-auto w-full max-w-[240px] md:max-w-[260px] lg:max-w-[300px]">
              <div className="hidden md:block">
                <ProductFrame />
              </div>
            </div>
          </div>

          {/* Metrics */}
          <Reveal className="mx-auto mt-10 grid max-w-3xl grid-cols-3 gap-2 sm:mt-12 sm:gap-3 lg:mt-14">
            {[
              { value: 12840, suffix: "+", label: "Orders this week" },
              { value: 4, suffix: " min", label: "Avg pickup ETA" },
              { value: 98, suffix: "%", label: "On-time rate" },
            ].map((s) => (
              <div
                key={s.label}
                className="surface-panel px-2 py-4 text-center sm:px-4 sm:py-5"
              >
                <p className="text-lg font-bold tracking-tight text-white sm:text-2xl lg:text-3xl">
                  <CountUp value={s.value} suffix={s.suffix} />
                </p>
                <p className="mt-1 text-[9px] leading-tight text-zinc-500 sm:mt-1.5 sm:text-xs">
                  {s.label}
                </p>
              </div>
            ))}
          </Reveal>

          {/* Trust strip */}
          <Reveal className="mt-10 border-t border-white/[0.05] pt-6 sm:mt-12 sm:pt-8">
            <p className="mb-3 text-center text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-600 sm:mb-4 sm:text-[11px]">
              Powered by
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 sm:gap-x-8 sm:gap-y-3">
              {stack.map((name) => (
                <span
                  key={name}
                  className="text-xs font-semibold tracking-tight text-zinc-500 transition hover:text-zinc-300 sm:text-sm"
                >
                  {name}
                </span>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* Offers */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-5 flex items-end justify-between gap-3 sm:mb-6">
            <div>
              <h2 className="type-title">Offers for you</h2>
              <p className="mt-1 text-sm text-zinc-500">
                Food, liquor, cannabis and rides - deals that feel personal.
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

      {/* Category callouts */}
      <section className="section-divider">
        <div className="container-app py-8 sm:py-10">
          <Reveal className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                href: "/order?type=FASHION",
                title: "Fashion",
                body: "Apparel, sneakers and accessories same-day.",
                icon: Shirt,
                tone: "bg-fuchsia-400/15 text-fuchsia-300 hover:border-fuchsia-400/30",
              },
              {
                href: "/order?type=BEAUTY",
                title: "Beauty",
                body: "Skincare, makeup and fragrance restocks.",
                icon: Heart,
                tone: "bg-rose-400/15 text-rose-300 hover:border-rose-400/30",
              },
              {
                href: "/order?type=PHARMACY",
                title: "Pharmaceuticals",
                body: "Scripts, OTC and wellness from licensed pharmacies.",
                icon: Pill,
                tone: "bg-sky-400/15 text-sky-300 hover:border-sky-400/30",
              },
              {
                href: "/order?type=LIQUOR",
                title: "Liquor",
                body: "Wine, spirits, beer and mixers from licensed stores.",
                icon: Wine,
                tone: "bg-amber-400/15 text-amber-300 hover:border-amber-400/30",
                age: true,
              },
              {
                href: "/order?type=CANNABIS",
                title: "Cannabis",
                body: "Licensed partners. Discrete delivery with ID check.",
                icon: Leaf,
                tone: "bg-primary/12 text-primary hover:border-primary/30",
                age: true,
              },
            ].map(({ href, title, body, icon: Icon, tone, age }) => (
              <Link
                key={href}
                href={href}
                className={`group surface-panel flex items-center gap-4 p-5 transition sm:p-6 ${tone.split(" ").filter((c) => c.startsWith("hover:")).join(" ")}`}
              >
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${tone
                    .split(" ")
                    .filter((c) => !c.startsWith("hover:"))
                    .join(" ")}`}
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
                <ArrowRight className="h-5 w-5 shrink-0 text-zinc-600 transition group-hover:text-primary" />
              </Link>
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

      {/* Why nowww */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-6 max-w-xl sm:mb-8">
            <h2 className="type-title">
              Built like infrastructure.
              <span className="text-primary"> Feels like magic.</span>
            </h2>
          </Reveal>

          <RevealStagger className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Brain,
                title: "One prompt, many services",
                body: "Grok plans multi-step jobs across rides, food, liquor and more.",
              },
              {
                icon: MapPinned,
                title: "Live maps that move with you",
                body: "Mapbox tracking from request to drop-off.",
              },
              {
                icon: ShieldCheck,
                title: "Age-gated done right",
                body: "Liquor and cannabis only after 18+ ID check on delivery.",
              },
              {
                icon: Zap,
                title: "SA-ready checkout",
                body: "Stripe cards and Ozow instant EFT in the same flow.",
                className: "sm:col-span-2 lg:col-span-3",
              },
            ].map(({ icon: Icon, title, body, className }) => (
              <RevealItem key={title} className={className}>
                <SpotlightCard className="h-full p-5 sm:p-6 lg:p-7">
                  <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/12 text-primary sm:mb-4 sm:h-11 sm:w-11">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <h3 className="text-base font-bold tracking-tight sm:text-lg">
                    {title}
                  </h3>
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
          <Reveal>
            <h2 className="type-title mb-6 sm:mb-8">
              Built with the people who move SA
            </h2>
          </Reveal>
          <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <Reveal>
              <NetworkPulse className="min-h-[240px] h-full sm:min-h-[300px]" />
            </Reveal>
            <RevealStagger className="grid gap-3">
              {[
                {
                  href: "/customer",
                  title: "Customers",
                  body: "Book, pay and track with Grok planning and live maps.",
                  icon: Users,
                },
                {
                  href: "/driver",
                  title: "Drivers",
                  body: "Go online, claim jobs and earn on your schedule.",
                  icon: Car,
                },
                {
                  href: "/merchant",
                  title: "Merchants",
                  body: "List products including liquor and cannabis (licensed).",
                  icon: Store,
                },
              ].map(({ href, title, body, icon: Icon }) => (
                <RevealItem key={href}>
                  <Link href={href} className="block">
                    <SpotlightCard className="p-4 transition hover:-translate-y-0.5 sm:p-5">
                      <div className="flex items-start gap-3 sm:gap-4">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/12 text-primary sm:h-12 sm:w-12">
                          <Icon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-bold tracking-tight sm:text-lg">
                            {title}
                          </h3>
                          <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                            {body}
                          </p>
                          <p className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary sm:mt-3">
                            Open portal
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
          <Reveal className="relative overflow-hidden rounded-[1.5rem] border border-primary/20 bg-gradient-to-b from-primary/[0.14] via-primary/[0.04] to-transparent px-5 py-12 text-center sm:rounded-[2rem] sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-0 h-40 w-[70%] -translate-x-1/2 rounded-full bg-primary/20 blur-[80px]"
            />
            <div className="relative">
              <LogoLockup className="mb-5 sm:mb-6" />
              <h2 className="type-display text-[1.75rem] sm:text-4xl">
                Anything. Anytime. Anywhere.
              </h2>
              <p className="type-body mx-auto mt-3 max-w-md sm:mt-4">
                Press{" "}
                <kbd className="rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 font-mono text-xs text-primary">
                  ⌘K
                </kbd>{" "}
                to jump anywhere, or start with a single order.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2.5 sm:mt-8 sm:gap-3">
                <Link
                  href="/order"
                  className="btn-shimmer inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-black transition hover:bg-[#33ffb2] sm:h-12 sm:px-7"
                >
                  Order now
                </Link>
                <Link
                  href="/join"
                  className="inline-flex h-11 items-center rounded-full border border-white/12 px-6 text-sm font-semibold transition hover:bg-white/5 sm:h-12 sm:px-7"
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
              The everything app for South Africa. Includes age-gated liquor and
              cannabis delivery.
            </p>
          </div>
          {[
            {
              title: "Services",
              links: [
                { href: "/ride", label: "Rides" },
                { href: "/feed", label: "Food & groceries" },
                { href: "/order?type=FASHION", label: "Fashion" },
                { href: "/order?type=BEAUTY", label: "Beauty" },
                { href: "/order?type=PHARMACY", label: "Pharmaceuticals" },
                { href: "/order?type=LIQUOR", label: "Liquor (18+)" },
                { href: "/order?type=CANNABIS", label: "Cannabis (18+)" },
                { href: "/offers", label: "Offers" },
              ],
            },
            {
              title: "Partners",
              links: [
                { href: "/driver", label: "Drive with us" },
                { href: "/merchant", label: "Sell on nowww" },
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
        <div className="container-app mt-8 flex flex-col items-center justify-between gap-3 border-t border-white/[0.05] pt-6 text-center text-xs text-zinc-600 sm:mt-10 sm:flex-row sm:text-left">
          <span>© {new Date().getFullYear()} nowww. All rights reserved.</span>
          <span className="text-zinc-700">
            Please drink and consume responsibly. 18+ only.
          </span>
        </div>
      </footer>
    </AppShell>
  );
}
