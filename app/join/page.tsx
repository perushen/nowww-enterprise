import Link from "next/link";
import { ShoppingBag, Car, Store, Shield, ArrowRight } from "lucide-react";
import { LogoLockup } from "@/components/site/logo";
import { AuroraBg } from "@/components/wow/aurora-bg";

const portals = [
  {
    href: "/customer",
    title: "Customer",
    blurb:
      "Rides, beauty, liquor, cannabis, fashion and more. Track and pay in one place.",
    icon: ShoppingBag,
    accent: "#00ff9f",
    cta: "Customer signup",
  },
  {
    href: "/driver",
    title: "Driver",
    blurb: "Go online, accept jobs and complete trips on your schedule.",
    icon: Car,
    accent: "#5eead4",
    cta: "Driver onboarding",
  },
  {
    href: "/merchant",
    title: "Merchant",
    blurb:
      "List beauty, liquor, cannabis, fashion, food and fulfil local demand.",
    icon: Store,
    accent: "#86efac",
    cta: "Merchant onboarding",
  },
  {
    href: "/admin",
    title: "Enterprise",
    blurb: "Ops console for GMV, orders, vendors, users and marketplace health.",
    icon: Shield,
    accent: "#a7f3d0",
    cta: "Open admin",
  },
];

export default function JoinPage() {
  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg text-white">
      <AuroraBg />

      <div className="container-app relative py-14 sm:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <LogoLockup className="mx-auto mb-8 justify-center" />
          <h1 className="display-title text-balance text-4xl sm:text-5xl">
            One platform.{" "}
            <span className="text-primary">Three independent apps.</span>
          </h1>
          <p className="body-muted mx-auto mt-4 max-w-lg text-base">
            Customers, drivers and merchants each get their own signup and
            workspace, connected through the same live marketplace.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/auth/sign-in"
              className="btn-shimmer inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-black transition hover:bg-[#33ffb2]"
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

        <div className="stagger mx-auto mt-14 grid max-w-4xl gap-4 sm:grid-cols-2">
          {portals.map(({ href, title, blurb, icon: Icon, accent, cta }) => (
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
              <p className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                {cta}
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
