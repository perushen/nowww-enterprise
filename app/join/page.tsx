import Image from "next/image";
import Link from "next/link";
import { ShoppingBag, Car, Store, Shield } from "lucide-react";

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
    <div className="min-h-[100dvh] bg-bg px-4 py-12 text-white">
      <div className="mx-auto max-w-4xl text-center">
        <Image
          src="/nowww-logo.png"
          alt="nowww"
          width={160}
          height={48}
          className="mx-auto h-12 w-auto object-contain"
          priority
        />
        <h1 className="mt-8 text-4xl font-bold tracking-tight sm:text-5xl">
          One platform. Three independent apps.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-gray-400">
          Customers, drivers and merchants each have their own signup,
          onboarding and workspace — connected through the same live
          marketplace.
        </p>
      </div>

      <div className="mx-auto mt-12 grid max-w-4xl gap-4 sm:grid-cols-2">
        {portals.map(({ href, title, blurb, icon: Icon, accent, cta }) => (
          <Link
            key={href}
            href={href}
            className="card-surface group flex flex-col p-6 transition hover:border-white/20"
          >
            <div
              className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{ background: `${accent}22`, color: accent }}
            >
              <Icon className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-semibold">{title}</h2>
            <p className="mt-2 flex-1 text-sm text-gray-400">{blurb}</p>
            <p className="mt-4 text-sm font-semibold text-primary group-hover:underline">
              {cta} →
            </p>
          </Link>
        ))}
      </div>

      <p className="mt-10 text-center text-sm text-gray-500">
        Or continue to the{" "}
        <Link href="/" className="text-primary hover:underline">
          consumer home
        </Link>
      </p>
    </div>
  );
}
