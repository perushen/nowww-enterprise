import Link from "next/link";
import {
  Car,
  Utensils,
  Package,
  Pill,
  Hotel,
  Plane,
  Tag,
  Sparkles,
  ArrowRight,
  Users,
  Store,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { AiCommand } from "@/components/home/ai-command";
import { LogoLockup } from "@/components/site/logo";
import { aiIntents, serviceCatalog } from "@/lib/brand";

const icons = {
  RIDE: Car,
  GROCERY: Utensils,
  DELIVERY: Package,
  PHARMACY: Pill,
  HOTEL: Hotel,
  FLIGHT: Plane,
} as const;

export default function HomePage() {
  return (
    <AppShell>
      {/* Hero */}
      <section className="relative overflow-hidden px-4 pb-12 pt-10 sm:px-6 sm:pt-14">
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-[-120px] h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-primary/[0.09] blur-[110px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"
        />

        <div className="relative mx-auto max-w-6xl">
          <div className="fade-up mb-10 flex flex-col items-center text-center">
            <LogoLockup className="mb-8 justify-center" />
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <Sparkles className="h-3.5 w-3.5" />
              AI super app for South Africa
            </p>
            <h1 className="max-w-2xl text-balance text-5xl font-bold tracking-tighter sm:text-6xl md:text-7xl">
              <span className="gradient-text">Anything.</span>
              <br />
              Anytime.
              <br />
              Anywhere.
            </h1>
            <p className="mt-5 max-w-md text-balance text-base text-zinc-400 sm:text-lg">
              Rides, food, deliveries and more - with Grok planning, live maps,
              and SA payments.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/order"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-7 text-sm font-semibold text-black shadow-[0_0_32px_-8px_rgb(0_255_159/0.7)] transition hover:bg-[#33ffb2]"
              >
                Order now
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/join"
                className="inline-flex h-12 items-center gap-2 rounded-full border border-white/12 bg-white/[0.03] px-7 text-sm font-semibold text-white transition hover:bg-white/[0.06]"
              >
                Open portals
              </Link>
            </div>
          </div>

          <div className="fade-up">
            <AiCommand />
          </div>

          <div className="stagger mx-auto mt-12 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-3">
            {serviceCatalog.map((s) => {
              const Icon = icons[s.key];
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className="card-surface group flex flex-col gap-3 p-5"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/12 text-primary transition duration-300 group-hover:scale-105 group-hover:bg-primary group-hover:text-black">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="font-semibold tracking-tight">{s.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                      {s.description}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Intents */}
      <section className="border-t border-white/[0.06] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Popular asks
              </h2>
              <p className="mt-1 text-sm text-zinc-500">
                One tap into multi-service orchestration.
              </p>
            </div>
            <Link
              href="/offers"
              className="hidden items-center gap-1.5 text-sm font-medium text-primary hover:underline sm:inline-flex"
            >
              <Tag className="h-4 w-4" />
              Offers
            </Link>
          </div>

          <div className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {aiIntents.map((intent) => (
              <Link
                key={intent.id}
                href={`/order?prompt=${encodeURIComponent(intent.prompt)}`}
                className="card-surface flex gap-3.5 p-5"
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-medium leading-snug tracking-tight">
                    {intent.prompt}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
                    {intent.subtitle}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Portals strip */}
      <section className="border-t border-white/[0.06] px-4 py-16 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-4 md:grid-cols-3">
          {[
            {
              href: "/customer",
              title: "Customers",
              body: "Book, pay, track - your personal super app.",
              icon: Users,
            },
            {
              href: "/driver",
              title: "Drivers",
              body: "Go online and claim jobs independently.",
              icon: Car,
            },
            {
              href: "/merchant",
              title: "Merchants",
              body: "List products and serve local demand.",
              icon: Store,
            },
          ].map(({ href, title, body, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="card-surface group relative overflow-hidden p-6"
            >
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-primary/10 blur-2xl transition group-hover:bg-primary/20" />
              <Icon className="relative mb-4 h-6 w-6 text-primary" />
              <h3 className="relative text-lg font-semibold tracking-tight">
                {title}
              </h3>
              <p className="relative mt-2 text-sm text-zinc-500">{body}</p>
              <p className="relative mt-4 text-sm font-medium text-primary">
                Open portal →
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-white/[0.06] px-4 py-16 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 rounded-[2rem] border border-primary/20 bg-gradient-to-b from-primary/[0.12] via-primary/[0.04] to-transparent px-6 py-14 text-center sm:px-12">
          <LogoLockup />
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Built for how SA actually moves
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-zinc-400">
              Customers, drivers and merchants - one live network with Grok,
              Mapbox, Stripe and Ozow.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              href="/join"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
            >
              Get started
            </Link>
            <Link
              href="/admin"
              className="rounded-full border border-white/12 px-6 py-3 text-sm font-semibold transition hover:bg-white/5"
            >
              Enterprise
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.06] px-4 py-10 text-center text-xs text-zinc-600 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 sm:flex-row sm:text-left">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-white">
              now<span className="text-primary">ww</span>
            </span>
            <span>© {new Date().getFullYear()}</span>
          </div>
          <div className="flex flex-wrap justify-center gap-5">
            <Link href="/join" className="hover:text-primary">
              Portals
            </Link>
            <Link href="/ride" className="hover:text-primary">
              Ride
            </Link>
            <Link href="/admin" className="hover:text-primary">
              Admin
            </Link>
            <a
              href="https://www.nowww.co.za"
              className="hover:text-primary"
              target="_blank"
              rel="noreferrer"
            >
              nowww.co.za
            </a>
          </div>
        </div>
      </footer>
    </AppShell>
  );
}
