"use client";

import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Car,
  Heart,
  Leaf,
  Pill,
  Shirt,
  Store,
  Utensils,
  Wine,
} from "lucide-react";
import { AiCommand } from "@/components/home/ai-command";
import { Logo } from "@/components/site/logo";
import { CommandPalette } from "@/components/wow/command-palette";
import { cn } from "@/lib/utils";

const navLinks = [
  { href: "/agent", label: "Noah" },
  { href: "#services", label: "Services" },
  { href: "/join", label: "Join" },
  { href: "/onboard/merchant", label: "Stores" },
  { href: "/onboard/driver", label: "Generals" },
];

const services = [
  { href: "/ride", label: "Rides", icon: Car },
  { href: "/feed", label: "Food", icon: Utensils },
  { href: "/order?type=BEAUTY", label: "Beauty", icon: Heart },
  { href: "/order?type=LIQUOR", label: "Liquor", icon: Wine, age: true },
  { href: "/order?type=CANNABIS", label: "Cannabis", icon: Leaf, age: true },
  { href: "/order?type=FASHION", label: "Fashion", icon: Shirt },
  { href: "/order?type=PHARMACY", label: "Pharma", icon: Pill },
  { href: "/merchant", label: "Merchants", icon: Store },
];

/** Highlighted lifestyle verticals */
const featured: Array<{
  href: string;
  title: string;
  body: string;
  icon: typeof Heart;
  tone: string;
  iconTone: string;
  age?: boolean;
}> = [
  {
    href: "/order?type=BEAUTY",
    title: "Beauty",
    body: "Skincare, makeup and fragrance - restocked to your door.",
    icon: Heart,
    tone: "from-rose-500/20 via-transparent to-transparent",
    iconTone: "bg-rose-400/15 text-rose-300",
  },
  {
    href: "/order?type=LIQUOR",
    title: "Liquor",
    body: "Wine, spirits, beer and mixers from licensed stores.",
    icon: Wine,
    tone: "from-amber-400/20 via-transparent to-transparent",
    iconTone: "bg-amber-400/15 text-amber-300",
    age: true,
  },
  {
    href: "/order?type=CANNABIS",
    title: "Cannabis",
    body: "Legal cannabis with discrete delivery and 18+ ID check.",
    icon: Leaf,
    tone: "from-emerald-400/20 via-transparent to-transparent",
    iconTone: "bg-primary/12 text-primary",
    age: true,
  },
];

export function PremiumLanding() {
  const reduce = useReducedMotion();

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Fixed premium navbar */}
      <nav className="glass fixed top-0 z-50 w-full border-b border-white/10">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:h-20 sm:px-8">
          <Logo height={32} className="sm:hidden" />
          <div className="hidden items-center gap-3 sm:flex">
            <Image
              src="/nowww-logo.png"
              alt="nowww"
              width={130}
              height={42}
              className="h-9 w-auto drop-shadow-xl"
              priority
            />
          </div>

          <div className="hidden items-center gap-6 text-sm font-medium text-white/80 md:flex lg:gap-8">
            {navLinks.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="transition hover:text-white"
              >
                {l.label}
              </Link>
            ))}
            <Link
              href="/agent"
              className="btn-primary rounded-2xl px-6 py-2.5 text-sm lg:px-8 lg:py-3"
            >
              Launch App
            </Link>
          </div>

          <Link
            href="/agent"
            className="btn-primary rounded-2xl px-4 py-2 text-sm md:hidden"
          >
            Launch
          </Link>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative flex min-h-[100dvh] items-center justify-center pt-16 sm:pt-20">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(#1f1f1f_0.5px,transparent_1px)] [background-size:4px_4px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(0_255_159/0.08),transparent_55%)]"
        />

        <div className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-40 pt-10 text-center sm:px-6 sm:pb-48 md:pb-56">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.23, 1, 0.32, 1] }}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-4 py-1.5 text-[10px] font-medium uppercase tracking-[0.22em] text-primary sm:mb-8 sm:text-xs sm:tracking-[0.28em]"
          >
            Live · customers · stores · Generals
          </motion.div>

          <motion.h1
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.05, ease: [0.23, 1, 0.32, 1] }}
            className="mb-5 text-[clamp(3rem,12vw,7.5rem)] font-black leading-[0.88] tracking-[-0.06em] sm:mb-6 sm:tracking-[-0.07em]"
          >
            Anything.
            <br />
            Anytime.
            <br />
            <span className="neon">Anywhere.</span>
          </motion.h1>

          <motion.p
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.12 }}
            className="mx-auto mb-8 max-w-2xl text-balance text-lg text-white/70 sm:mb-10 sm:text-xl md:text-2xl"
          >
            Rides, food, beauty, liquor, cannabis and more — one conversation
            with Noah. Live alerts keep customers, stores and Generals in sync.
          </motion.p>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.18 }}
            className="mx-auto mb-10 flex max-w-xl flex-col justify-center gap-3 sm:mb-12 sm:flex-row sm:gap-4"
          >
            <Link
              href="/agent"
              className="btn-primary inline-flex items-center justify-center gap-2 rounded-3xl px-8 py-4 text-base font-semibold sm:px-12 sm:py-5 sm:text-lg"
            >
              Talk to Noah
              <ArrowRight className="h-5 w-5" />
            </Link>
            <Link
              href="/join"
              className="inline-flex items-center justify-center rounded-3xl border border-white/30 px-8 py-4 text-base font-semibold transition hover:bg-white/5 sm:px-10 sm:py-5 sm:text-lg"
            >
              Onboard now
            </Link>
          </motion.div>

          {/* Live agent omnibar */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.24 }}
            className="relative z-20 mx-auto max-w-xl"
          >
            <AiCommand />
          </motion.div>
        </div>

        {/* Premium hero visual */}
        <div className="pointer-events-none absolute bottom-0 right-0 z-[5] w-full max-w-[min(100%,820px)] opacity-80 sm:opacity-90">
          <Image
            src="/hero-premium.jpg"
            alt="nowww premium experience"
            width={1640}
            height={920}
            className="h-auto w-full rounded-tl-[48px] object-cover shadow-2xl sm:rounded-tl-[80px] md:rounded-tl-[120px]"
            priority
          />
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/20 to-transparent"
          />
          <div
            aria-hidden
            className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-[var(--bg)] to-transparent"
          />
        </div>
      </section>

      {/* Agentic commerce */}
      <section
        id="agent"
        className="relative z-10 mx-auto max-w-5xl border-t border-white/10 px-4 py-16 sm:px-6 sm:py-24"
      >
        <div className="mb-10 text-center sm:mb-16">
          <div className="mb-3 text-xs font-medium tracking-[0.28em] text-[var(--accent)] sm:text-sm">
            AGENTIC COMMERCE
          </div>
          <h2 className="text-[clamp(2rem,6vw,4.5rem)] font-black leading-[0.95] tracking-[-0.04em]">
            One message.
            <br />
            Everything handled.
          </h2>
        </div>

        <div className="glass rounded-3xl p-8 text-center sm:p-12">
          <p className="mx-auto max-w-3xl text-xl leading-snug text-white/90 sm:text-2xl md:text-3xl">
            &ldquo;Book me a ride to the airport, order sushi, grab my skincare
            restock, and add a bottle of wine - all with one message.&rdquo;
          </p>
          <div className="mt-6 text-[10px] font-medium tracking-[0.22em] text-[var(--accent)] sm:mt-8 sm:text-xs sm:tracking-[0.28em]">
            POWERED BY GROK · INSTANT · 18+ WHERE REQUIRED
          </div>
        </div>
      </section>

      {/* Featured: Beauty, Liquor, Cannabis */}
      <section
        id="lifestyle"
        className="relative z-10 mx-auto max-w-6xl border-t border-white/10 px-4 py-16 sm:px-6 sm:py-24"
      >
        <div className="mb-10 text-center sm:mb-14">
          <div className="mb-3 text-xs font-medium tracking-[0.28em] text-[var(--accent)]">
            LIFESTYLE
          </div>
          <h2 className="text-[clamp(1.75rem,4vw,3rem)] font-black tracking-[-0.04em]">
            Beauty. Liquor. Cannabis.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/55 sm:text-base">
            Same-day delivery across Durban. Age-gated products need valid ID on
            delivery.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {featured.map(
            ({ href, title, body, icon: Icon, tone, iconTone, age }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "card-hover group relative overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 sm:p-8",
                  `bg-gradient-to-br ${tone}`,
                )}
              >
                <span
                  className={cn(
                    "mb-5 flex h-12 w-12 items-center justify-center rounded-2xl transition group-hover:scale-105",
                    iconTone,
                  )}
                >
                  <Icon className="h-6 w-6" strokeWidth={1.75} />
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xl font-bold tracking-tight">{title}</h3>
                  {age && <span className="age-badge">18+</span>}
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white/60">
                  {body}
                </p>
                <p className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)]">
                  Order now
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </p>
              </Link>
            ),
          )}
        </div>

        <div className="mt-6 flex flex-wrap justify-center gap-3 text-xs text-white/40">
          <Link
            href="/order?type=LIQUOR&prompt=wine"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Wine
          </Link>
          <Link
            href="/order?type=LIQUOR&prompt=spirits"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Spirits
          </Link>
          <Link
            href="/order?type=BEAUTY&prompt=skincare"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Skincare
          </Link>
          <Link
            href="/order?type=BEAUTY&prompt=makeup"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Makeup
          </Link>
          <Link
            href="/order?type=CANNABIS&prompt=flower"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Flower
          </Link>
          <Link
            href="/order?type=CANNABIS&prompt=edibles"
            className="rounded-full border border-white/10 px-3 py-1.5 transition hover:border-[var(--accent)]/40 hover:text-white"
          >
            Edibles
          </Link>
        </div>
      </section>

      {/* Services grid */}
      <section
        id="services"
        className="relative z-10 mx-auto max-w-6xl border-t border-white/10 px-4 py-16 sm:px-6 sm:py-24"
      >
        <div className="mb-10 flex flex-col items-start justify-between gap-4 sm:mb-14 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 text-xs font-medium tracking-[0.28em] text-[var(--accent)]">
              SERVICES
            </div>
            <h2 className="text-[clamp(1.75rem,4vw,3rem)] font-black tracking-[-0.04em]">
              Everything. One network.
            </h2>
          </div>
          <Link
            href="/order"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline"
          >
            Open full catalog
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4">
          {services.map(({ href, label, icon: Icon, age }) => (
            <Link
              key={href + label}
              href={href}
              className={cn(
                "card-hover group rounded-3xl border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6",
              )}
            >
              <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)] transition group-hover:bg-[var(--accent)] group-hover:text-black">
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold tracking-tight">{label}</p>
                {age && <span className="age-badge">18+</span>}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Portals */}
      <section className="relative z-10 mx-auto max-w-6xl border-t border-white/10 px-4 py-16 sm:px-6 sm:py-24">
        <div className="mb-10 text-center sm:mb-14">
          <div className="mb-3 text-xs font-medium tracking-[0.28em] text-[var(--accent)]">
            ECOSYSTEM
          </div>
          <h2 className="text-[clamp(1.75rem,4vw,3rem)] font-black tracking-[-0.04em]">
            Built for everyone who moves SA
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              href: "/customer",
              title: "Customers",
              body: "Book, pay and track with Grok planning.",
            },
            {
              href: "/driver",
              title: "Drivers",
              body: "Go online, claim jobs, earn on your schedule.",
            },
            {
              href: "/merchant",
              title: "Merchants",
              body: "List beauty, liquor, cannabis, fashion, food and more.",
            },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="card-hover glass rounded-3xl p-7 sm:p-8"
            >
              <h3 className="text-xl font-bold tracking-tight">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/60">
                {item.body}
              </p>
              <p className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)]">
                Open portal
                <ArrowRight className="h-4 w-4" />
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative z-10 border-t border-white/10 px-4 py-16 sm:px-6 sm:py-24">
        <div className="glass mx-auto max-w-5xl rounded-[2rem] px-6 py-14 text-center sm:px-12 sm:py-20">
          <h2 className="text-[clamp(2rem,5vw,3.5rem)] font-black tracking-[-0.04em]">
            Ready when you are.
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-white/60">
            Launch the app, talk to the agent, or open a portal for your role.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              href="/agent"
              className="btn-primary rounded-3xl px-10 py-4 text-base font-semibold"
            >
              Launch App
            </Link>
            <Link
              href="/join"
              className="rounded-3xl border border-white/30 px-10 py-4 text-base font-semibold transition hover:bg-white/5"
            >
              Open portals
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 px-4 py-10 text-center text-xs text-white/40 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 sm:flex-row sm:text-left">
          <Image
            src="/nowww-logo.png"
            alt="nowww"
            width={100}
            height={32}
            className="h-7 w-auto opacity-80"
          />
          <p>© {new Date().getFullYear()} nowww. Anything. Anytime. Anywhere.</p>
          <div className="flex flex-wrap justify-center gap-4 sm:justify-end">
            <Link href="/order?type=BEAUTY" className="hover:text-[var(--accent)]">
              Beauty
            </Link>
            <Link href="/order?type=LIQUOR" className="hover:text-[var(--accent)]">
              Liquor
            </Link>
            <Link
              href="/order?type=CANNABIS"
              className="hover:text-[var(--accent)]"
            >
              Cannabis
            </Link>
            <Link href="/ride" className="hover:text-[var(--accent)]">
              Ride
            </Link>
            <Link href="/admin" className="hover:text-[var(--accent)]">
              Enterprise
            </Link>
          </div>
        </div>
      </footer>

      <CommandPalette />
    </div>
  );
}
