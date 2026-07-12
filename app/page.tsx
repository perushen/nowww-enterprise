import Image from "next/image";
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
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { AiCommand } from "@/components/home/ai-command";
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
      <section className="relative overflow-hidden px-4 pb-10 pt-10 sm:px-6 sm:pt-14">
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-primary/10 blur-[100px]"
        />

        <div className="relative mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col items-center text-center">
            <Image
              src="/nowww-logo.png"
              alt="nowww"
              width={200}
              height={64}
              className="mb-6 h-14 w-auto object-contain sm:h-16"
              priority
            />
            <h1 className="max-w-xl text-4xl font-bold tracking-tighter sm:text-5xl md:text-6xl">
              Anything.
              <br />
              Anytime.
              <br />
              Anywhere.
            </h1>
            <p className="mt-4 max-w-md text-base text-gray-400 sm:text-lg">
              South Africa&apos;s AI super app for rides, food, deliveries and
              more. Just ask.
            </p>
          </div>

          <AiCommand />

          <div className="mx-auto mt-12 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-3">
            {serviceCatalog.map((s) => {
              const Icon = icons[s.key];
              return (
                <Link
                  key={s.key}
                  href={s.href}
                  className="card-surface group flex flex-col gap-3 p-4 transition hover:border-primary/35 hover:bg-primary/5"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/15 text-primary transition group-hover:bg-primary group-hover:text-black">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-semibold">{s.label}</p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      {s.description}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="border-t border-white/5 px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Popular asks
              </h2>
              <p className="mt-1 text-sm text-gray-400">
                One tap into multi-service orchestration.
              </p>
            </div>
            <Link
              href="/offers"
              className="hidden items-center gap-1 text-sm text-primary hover:underline sm:inline-flex"
            >
              <Tag className="h-4 w-4" />
              Offers
            </Link>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {aiIntents.map((intent) => (
              <Link
                key={intent.id}
                href={`/order?prompt=${encodeURIComponent(intent.prompt)}`}
                className="card-surface flex gap-3 p-4 transition hover:border-primary/30"
              >
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-medium leading-snug">{intent.prompt}</p>
                  <p className="mt-1 text-xs text-gray-500">{intent.subtitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t border-white/5 px-4 py-14 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-8 rounded-3xl border border-primary/20 bg-gradient-to-b from-primary/10 to-transparent px-6 py-12 text-center sm:px-12">
          <Image
            src="/nowww-icon.png"
            alt=""
            width={56}
            height={56}
            className="rounded-2xl"
          />
          <div>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Built for how SA actually moves
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-gray-400">
              Feed, Ride, Offers and Orders in one place, with Grok-powered
              planning that understands local context.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              href="/join"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-black transition hover:bg-primary/90"
            >
              Join as customer, driver or merchant
            </Link>
            <Link
              href="/admin"
              className="rounded-full border border-white/15 px-6 py-3 text-sm font-semibold transition hover:bg-white/5"
            >
              Enterprise
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/5 px-4 py-8 text-center text-xs text-gray-500 sm:px-6">
        <p>
          <span className="font-semibold text-white">nowww</span> · ©{" "}
          {new Date().getFullYear()} · Anything, Anytime, Anywhere
        </p>
        <p className="mt-1">
          Inspired by{" "}
          <a
            href="https://www.nowww.co.za"
            className="text-primary hover:underline"
            target="_blank"
            rel="noreferrer"
          >
            nowww.co.za
          </a>
        </p>
      </footer>
    </AppShell>
  );
}
