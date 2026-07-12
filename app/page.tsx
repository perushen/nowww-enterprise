import Link from "next/link";
import {
  ArrowRight,
  Car,
  Store,
  Users,
  Sparkles,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { AiCommand } from "@/components/home/ai-command";
import { ServicePillars } from "@/components/home/service-pillars";
import { PromoStrip } from "@/components/home/promo-strip";
import { LogoLockup } from "@/components/site/logo";

export default function HomePage() {
  return (
    <AppShell>
      {/* Hero - Careem "everything app" booking-first */}
      <section className="relative overflow-hidden px-4 pb-10 pt-8 sm:px-6 sm:pt-12">
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-[-140px] h-[480px] w-[820px] -translate-x-1/2 rounded-full bg-primary/[0.1] blur-[120px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/35 to-transparent"
        />

        <div className="relative mx-auto max-w-6xl">
          <div className="fade-up mb-8 flex flex-col items-center text-center">
            <LogoLockup className="mb-6 justify-center" />
            <h1 className="max-w-3xl text-balance text-4xl font-bold tracking-tighter sm:text-5xl md:text-6xl">
              The everything app
              <br />
              <span className="text-primary">for South Africa</span>
            </h1>
            <p className="mt-4 max-w-md text-balance text-base text-zinc-400 sm:text-lg">
              Go, eat, get and pay - rides, food, deliveries and more in one place.
            </p>
          </div>

          <div className="fade-up">
            <AiCommand />
          </div>
        </div>
      </section>

      {/* Promos - Careem Plus style horizontal strip */}
      <section className="border-t border-white/[0.06] px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
              Offers for you
            </h2>
            <Link
              href="/offers"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              View all
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <PromoStrip />
        </div>
      </section>

      {/* Pillars - Go / Eat / Get / Pay */}
      <section className="border-t border-white/[0.06] px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <ServicePillars />
        </div>
      </section>

      {/* Partner story cards - Captains / merchants / customers */}
      <section className="border-t border-white/[0.06] px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="mb-8 text-2xl font-bold tracking-tight sm:text-3xl">
            Built with the people who move SA
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                href: "/customer",
                title: "Customers",
                body: "Book, pay and track with Grok planning and live maps.",
                icon: Users,
                accent: "bg-primary/15",
              },
              {
                href: "/driver",
                title: "Drivers",
                body: "Go online, claim jobs and earn on your schedule.",
                icon: Car,
                accent: "bg-emerald-500/15",
              },
              {
                href: "/merchant",
                title: "Merchants",
                body: "List products and serve neighbourhood demand.",
                icon: Store,
                accent: "bg-teal-400/15",
              },
            ].map(({ href, title, body, icon: Icon, accent }) => (
              <Link
                key={href}
                href={href}
                className="group relative flex min-h-[220px] flex-col justify-end overflow-hidden rounded-3xl border border-white/10 p-6 transition hover:border-primary/30"
              >
                <div
                  aria-hidden
                  className={`absolute inset-0 ${accent} transition group-hover:scale-105`}
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-[#070708] via-[#070708]/70 to-transparent"
                />
                <Icon className="relative mb-4 h-7 w-7 text-primary" />
                <h3 className="relative text-xl font-bold tracking-tight">
                  {title}
                </h3>
                <p className="relative mt-2 text-sm leading-relaxed text-zinc-400">
                  {body}
                </p>
                <p className="relative mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                  Open portal
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* About strip */}
      <section className="border-t border-white/[0.06] px-4 py-14 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-8 rounded-[2rem] border border-white/10 bg-gradient-to-br from-primary/[0.08] via-transparent to-transparent p-8 sm:grid-cols-[1.2fr_1fr] sm:p-12">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-primary">
              <Sparkles className="h-4 w-4" />
              About nowww
            </p>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Simplify how South Africa moves, eats and pays
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-relaxed text-zinc-400 sm:text-base">
              One network for customers, drivers and merchants. Grok plans the
              ask. Mapbox tracks the trip. Stripe and Ozow handle checkout.
            </p>
            <Link
              href="/join"
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
            >
              Get started
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 self-end">
            {[
              { k: "Services", v: "Rides to flights" },
              { k: "Payments", v: "Stripe + Ozow" },
              { k: "AI", v: "Grok planning" },
              { k: "Maps", v: "Live tracking" },
            ].map((item) => (
              <div
                key={item.k}
                className="rounded-2xl border border-white/10 bg-black/30 p-4"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  {item.k}
                </p>
                <p className="mt-1 text-sm font-semibold text-white">{item.v}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-white/[0.06] px-4 py-14 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 rounded-[2rem] border border-primary/20 bg-gradient-to-b from-primary/[0.12] via-primary/[0.04] to-transparent px-6 py-14 text-center sm:px-12">
          <LogoLockup />
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Anything. Anytime. Anywhere.
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-zinc-400">
              Download the flow that matches your day - customer, driver or
              merchant.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              href="/order"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
            >
              Order now
            </Link>
            <Link
              href="/join"
              className="rounded-full border border-white/12 px-6 py-3 text-sm font-semibold transition hover:bg-white/5"
            >
              Open portals
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.06] px-4 py-12 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <p className="text-lg font-bold tracking-tighter text-white">nowww</p>
            <p className="mt-2 max-w-xs text-sm text-zinc-500">
              The everything app for South Africa.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Services
            </p>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li>
                <Link href="/ride" className="hover:text-primary">
                  Rides
                </Link>
              </li>
              <li>
                <Link href="/feed" className="hover:text-primary">
                  Food & groceries
                </Link>
              </li>
              <li>
                <Link href="/order" className="hover:text-primary">
                  Delivery
                </Link>
              </li>
              <li>
                <Link href="/offers" className="hover:text-primary">
                  Offers
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Partners
            </p>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li>
                <Link href="/driver" className="hover:text-primary">
                  Drive with us
                </Link>
              </li>
              <li>
                <Link href="/merchant" className="hover:text-primary">
                  Sell on nowww
                </Link>
              </li>
              <li>
                <Link href="/admin" className="hover:text-primary">
                  Enterprise
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Company
            </p>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li>
                <Link href="/join" className="hover:text-primary">
                  Join
                </Link>
              </li>
              <li>
                <a
                  href="https://www.nowww.co.za"
                  className="hover:text-primary"
                  target="_blank"
                  rel="noreferrer"
                >
                  nowww.co.za
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 max-w-6xl border-t border-white/[0.06] pt-6 text-center text-xs text-zinc-600 sm:text-left">
          © {new Date().getFullYear()} nowww. All rights reserved.
        </div>
      </footer>
    </AppShell>
  );
}
