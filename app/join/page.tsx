import Link from "next/link";
import {
  ShoppingBag,
  Car,
  Store,
  Shield,
  ArrowRight,
  Check,
  Clock,
  Wallet,
  Zap,
} from "lucide-react";
import { LogoLockup } from "@/components/site/logo";
import { AuroraBg } from "@/components/wow/aurora-bg";

const portals = [
  {
    href: "/onboard/customer",
    title: "Customers",
    blurb:
      "Rides, meals, beauty, liquor, cannabis, fashion and more - with Noah as your concierge.",
    icon: ShoppingBag,
    accent: "#00ff9f",
    cta: "Start as a customer",
    perks: ["Under 2 minutes", "Multi-service feed", "Agent ordering"],
  },
  {
    href: "/onboard/driver",
    title: "Generals",
    blurb:
      "Earn on rides and multi-vertical deliveries. Vehicle, documents, tiers, then go online.",
    icon: Car,
    accent: "#60a5fa",
    cta: "Become a General",
    perks: ["Flexible hours", "Rides + deliveries", "Transparent ZAR fares"],
  },
  {
    href: "/onboard/merchant",
    title: "Merchants",
    blurb:
      "List food, beauty, liquor, cannabis and fashion. 18+ compliance built into the flow.",
    icon: Store,
    accent: "#fbbf24",
    cta: "Partner with nowww",
    perks: ["Multi-vertical catalogue", "Agent discovery", "Stripe + Ozow"],
  },
  {
    href: "/admin",
    title: "Enterprise",
    blurb: "Ops console for GMV, orders, vendors, users and marketplace health.",
    icon: Shield,
    accent: "#a7f3d0",
    cta: "Open admin",
    perks: ["Live GMV", "Service mix", "User & vendor ops"],
  },
];

export default function JoinPage() {
  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-[var(--bg)] text-white">
      <AuroraBg />

      <div className="container-app relative py-12 sm:py-16">
        <div className="mx-auto max-w-3xl text-center">
          <LogoLockup className="mx-auto mb-8 justify-center" />
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
            Join the live network
          </p>
          <h1 className="text-balance text-4xl font-bold tracking-tighter sm:text-5xl md:text-6xl">
            Built for how South Africa{" "}
            <span className="text-primary">actually moves</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-zinc-500">
            Real stores, real Generals, real customers — guided onboarding with
            live alerts across every ecosystem. Documents, verticals, 18+
            compliance and ZAR-native payments in one flow.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/auth/sign-in"
              className="inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
            >
              Sign in
            </Link>
            <Link
              href="/"
              className="inline-flex h-11 items-center rounded-full border border-white/12 px-6 text-sm font-semibold transition hover:bg-white/5"
            >
              Back home
            </Link>
          </div>
        </div>

        <div className="mx-auto mt-12 grid max-w-4xl gap-3 sm:grid-cols-3">
          {[
            {
              icon: Clock,
              t: "Minutes, not days",
              d: "Guided steps with progress - not a blank form dump.",
            },
            {
              icon: Wallet,
              t: "SA money stack",
              d: "Stripe cards and Ozow Instant EFT from day one.",
            },
            {
              icon: Zap,
              t: "Live across ecosystems",
              d: "Orders, job requests and arrivals fan out in seconds to customers, stores and Generals.",
            },
          ].map(({ icon: Icon, t, d }) => (
            <div
              key={t}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
            >
              <Icon className="mb-3 h-5 w-5 text-primary" />
              <p className="font-semibold tracking-tight">{t}</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">{d}</p>
            </div>
          ))}
        </div>

        <div className="mx-auto mt-12 grid max-w-5xl gap-4 sm:grid-cols-2">
          {portals.map(
            ({ href, title, blurb, icon: Icon, accent, cta, perks }) => (
              <Link
                key={href}
                href={href}
                className="card-surface group flex flex-col p-6 sm:p-7"
              >
                <div
                  className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl transition duration-300 group-hover:scale-105"
                  style={{ background: `${accent}22`, color: accent }}
                >
                  <Icon className="h-6 w-6" strokeWidth={1.75} />
                </div>
                <h2 className="text-xl font-bold tracking-tight">{title}</h2>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-500">
                  {blurb}
                </p>
                <ul className="mt-4 space-y-1.5">
                  {perks.map((p) => (
                    <li
                      key={p}
                      className="flex items-center gap-2 text-xs text-zinc-400"
                    >
                      <Check className="h-3.5 w-3.5 text-primary" />
                      {p}
                    </li>
                  ))}
                </ul>
                <p className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  {cta}
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </p>
              </Link>
            ),
          )}
        </div>

        <div className="mx-auto mt-16 max-w-4xl border-t border-white/10 pt-12">
          <h2 className="text-center text-2xl font-bold tracking-tight">
            How General onboarding works
          </h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-4">
            {[
              "Create profile",
              "Add vehicle + tier",
              "Confirm documents",
              "Go online & earn",
            ].map((label, i) => (
              <li
                key={label}
                className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center"
              >
                <p className="text-2xl font-bold text-primary">{i + 1}</p>
                <p className="mt-2 text-sm font-medium">{label}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 text-center">
            <Link
              href="/onboard/driver"
              className="inline-flex h-11 items-center rounded-full bg-sky-400 px-7 text-sm font-semibold text-black transition hover:bg-sky-300"
            >
              Start General signup
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
