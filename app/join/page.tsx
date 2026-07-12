import Link from "next/link";
import { ShoppingBag, Car, Store, Shield, ArrowRight } from "lucide-react";
import { LogoLockup } from "@/components/site/logo";

const portals = [
  {
    href: "/customer",
    title: "Customer",
    blurb: "Order rides, groceries, deliveries. Track and pay.",
    icon: ShoppingBag,
    accent: "#00ff9f",
    cta: "Customer signup",
  },
  {
    href: "/driver",
    title: "Driver",
    blurb: "Go online, accept jobs, complete trips independently.",
    icon: Car,
    accent: "#60a5fa",
    cta: "Driver onboarding",
  },
  {
    href: "/merchant",
    title: "Merchant",
    blurb: "List products, manage catalogue, fulfil local demand.",
    icon: Store,
    accent: "#fbbf24",
    cta: "Merchant onboarding",
  },
  {
    href: "/admin",
    title: "Enterprise",
    blurb: "Ops console for the whole marketplace.",
    icon: Shield,
    accent: "#c084fc",
    cta: "Open admin",
  },
];

export default function JoinPage() {
  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg px-4 py-14 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 h-[480px] w-[800px] -translate-x-1/2 rounded-full bg-primary/[0.08] blur-[100px]"
      />

      <div className="relative mx-auto max-w-4xl text-center">
        <LogoLockup className="mx-auto mb-10 justify-center" />
        <h1 className="text-balance text-4xl font-bold tracking-tighter sm:text-5xl">
          One platform.{" "}
          <span className="text-primary">Three independent apps.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-balance text-zinc-400">
          Customers, drivers and merchants each have their own signup,
          onboarding and workspace - connected through the same live
          marketplace.
        </p>
      </div>

      <div className="stagger relative mx-auto mt-12 grid max-w-4xl gap-4 sm:grid-cols-2">
        {portals.map(({ href, title, blurb, icon: Icon, accent, cta }) => (
          <Link
            key={href}
            href={href}
            className="card-surface group flex flex-col p-6"
          >
            <div
              className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl transition duration-300 group-hover:scale-105"
              style={{ background: `${accent}22`, color: accent }}
            >
              <Icon className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-zinc-500">
              {blurb}
            </p>
            <p className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
              {cta}
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </p>
          </Link>
        ))}
      </div>

      <p className="relative mt-12 text-center text-sm text-zinc-600">
        Or continue to the{" "}
        <Link href="/" className="text-primary hover:underline">
          consumer home
        </Link>
      </p>
    </div>
  );
}
