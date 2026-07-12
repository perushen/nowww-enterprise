import Link from "next/link";
import {
  ArrowRight,
  Car,
  Store,
  Users,
  Sparkles,
  ShieldCheck,
  Zap,
  MapPinned,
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
      {/* Hero */}
      <section className="relative overflow-hidden pb-12 pt-6 sm:pb-16 sm:pt-10">
        <AuroraBg />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent"
        />

        <div className="container-app relative">
          <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
            <div className="fade-up text-center lg:text-left">
              <div className="mb-6 flex justify-center lg:justify-start">
                <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
                  </span>
                  Live in KZN
                </span>
              </div>

              <div className="mb-6 flex justify-center lg:hidden">
                <Logo height={40} href="/" />
              </div>

              <h1 className="display-title mx-auto max-w-xl text-balance text-[2.75rem] text-white sm:text-5xl md:text-6xl lg:mx-0 lg:text-[3.75rem]">
                The everything app
                <br />
                <span className="gradient-text">for South Africa</span>
              </h1>

              <p className="body-muted mx-auto mt-5 max-w-md text-base sm:text-lg lg:mx-0">
                Rides, food, deliveries and payments in one network. Ask once.
                nowww orchestrates the rest.
              </p>

              <div className="mt-8">
                <AiCommand />
              </div>

              <div className="mt-8 flex justify-center lg:justify-start">
                <LiveFeed />
              </div>
            </div>

            <div className="fade-up-delay hidden lg:block">
              <ProductFrame />
            </div>
          </div>

          {/* Metrics */}
          <Reveal className="mx-auto mt-14 grid max-w-3xl grid-cols-3 gap-3">
            {[
              { value: 12840, suffix: "+", label: "Orders this week" },
              { value: 4, suffix: " min", label: "Avg pickup ETA" },
              { value: 98, suffix: "%", label: "On-time rate" },
            ].map((s) => (
              <div
                key={s.label}
                className="surface-panel px-3 py-5 text-center sm:px-4"
              >
                <p className="text-xl font-bold tracking-tight text-white sm:text-3xl">
                  <CountUp value={s.value} suffix={s.suffix} />
                </p>
                <p className="mt-1.5 text-[10px] text-zinc-500 sm:text-xs">
                  {s.label}
                </p>
              </div>
            ))}
          </Reveal>

          {/* Trust strip */}
          <Reveal className="mt-12 border-t border-white/[0.05] pt-8">
            <p className="mb-4 text-center text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-600">
              Powered by
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
              {stack.map((name) => (
                <span
                  key={name}
                  className="text-sm font-semibold tracking-tight text-zinc-500 transition hover:text-zinc-300"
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
          <Reveal className="mb-6 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Offers for you
              </h2>
              <p className="mt-1 text-sm text-zinc-500">
                Deals that feel personal, not noisy.
              </p>
            </div>
            <Link
              href="/offers"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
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

      {/* Pillars */}
      <section className="section-divider section-y">
        <div className="container-app">
          <ServicePillars />
        </div>
      </section>

      {/* Why nowww - bento */}
      <section className="section-divider section-y">
        <div className="container-app">
          <Reveal className="mb-8 max-w-lg">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Built like infrastructure.
              <span className="text-primary"> Feels like magic.</span>
            </h2>
          </Reveal>

          <RevealStagger className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Sparkles,
                title: "One prompt, many services",
                body: "Grok plans multi-step jobs across rides, food and delivery.",
                className: "sm:col-span-2 lg:col-span-1",
              },
              {
                icon: MapPinned,
                title: "Live maps that move with you",
                body: "Mapbox tracking from request to drop-off.",
                className: "",
              },
              {
                icon: ShieldCheck,
                title: "SA-ready checkout",
                body: "Stripe cards and Ozow instant EFT in the same flow.",
                className: "",
              },
              {
                icon: Zap,
                title: "Three portals, one network",
                body: "Customers, drivers and merchants stay independent but connected.",
                className: "sm:col-span-2 lg:col-span-3",
              },
            ].map(({ icon: Icon, title, body, className }) => (
              <RevealItem key={title} className={className}>
                <SpotlightCard className="h-full p-6 sm:p-7">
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
          <Reveal>
            <h2 className="mb-8 text-2xl font-bold tracking-tight sm:text-3xl">
              Built with the people who move SA
            </h2>
          </Reveal>
          <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
            <Reveal>
              <NetworkPulse className="min-h-[300px] h-full" />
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
                  body: "List products and serve neighbourhood demand.",
                  icon: Store,
                },
              ].map(({ href, title, body, icon: Icon }) => (
                <RevealItem key={href}>
                  <Link href={href} className="block">
                    <SpotlightCard className="p-5 transition hover:-translate-y-0.5">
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
          <Reveal className="relative overflow-hidden rounded-[2rem] border border-primary/20 bg-gradient-to-b from-primary/[0.14] via-primary/[0.04] to-transparent px-6 py-16 text-center sm:px-12">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-0 h-40 w-[70%] -translate-x-1/2 rounded-full bg-primary/20 blur-[80px]"
            />
            <div className="relative">
              <LogoLockup className="mb-6" />
              <h2 className="display-title text-3xl sm:text-4xl">
                Anything. Anytime. Anywhere.
              </h2>
              <p className="mx-auto mt-4 max-w-md text-sm text-zinc-400 sm:text-base">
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

      <footer className="section-divider px-5 pb-12 pt-12 sm:px-7">
        <div className="container-app grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <Logo height={28} />
            <p className="mt-3 max-w-xs text-sm text-zinc-500">
              The everything app for South Africa.
            </p>
          </div>
          {[
            {
              title: "Services",
              links: [
                { href: "/ride", label: "Rides" },
                { href: "/feed", label: "Food & groceries" },
                { href: "/order", label: "Delivery" },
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
        <div className="container-app mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/[0.05] pt-6 text-xs text-zinc-600 sm:flex-row">
          <span>© {new Date().getFullYear()} nowww. All rights reserved.</span>
          <span className="text-zinc-700">Built for how SA actually moves</span>
        </div>
      </footer>
    </AppShell>
  );
}
