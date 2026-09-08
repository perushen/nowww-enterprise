import type { Metadata } from "next";
import { AppShell } from "@/components/site/app-shell";
import Link from "next/link";
import { ArrowRight, Pill, ShieldCheck, Wine } from "lucide-react";
import { getCategoryMeta, RESTRICTED_CATEGORY_NAV } from "@/lib/categories";
import { isAgeGated } from "@/lib/service-types";

export const metadata: Metadata = {
  title: "Licensed store",
  description:
    "liquor and pharmacy from licensed merchants on nowww. Valid ID checked on delivery.",
};

const ICONS = {
  LIQUOR: Wine,
  PHARMACY: Pill,
} as const;

export default function LicensedPage() {
  const categories = RESTRICTED_CATEGORY_NAV.map((type) => ({
    meta: getCategoryMeta(type),
    Icon: ICONS[type],
  })).filter((c) => c.meta);

  return (
    <AppShell><main id="main-content" className="relative z-10 mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
      <header className="mb-12 max-w-2xl">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5">
          <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
          <span className="text-xs font-semibold tracking-wide">
            Merchant requirements
          </span>
        </div>

        <h1 className="type-display text-balance text-foreground">
          Licensed store.
        </h1>

        <p className="type-body mt-5">
          Regulated categories are kept separate from the general marketplace.
          Check the merchant’s credentials before ordering. Liquor
          orders require a <strong className="text-foreground">18+ ID check</strong>{" "}
          on delivery, and pharmacy items may require a valid script.
        </p>

        <Link
          href="/"
          className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline"
        >
          Back to general offerings
          <ArrowRight className="h-4 w-4" />
        </Link>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map(({ meta, Icon }) => {
          if (!meta) return null;
          return (
            <Link
              key={meta.type}
              href={`/category/${meta.type.toLowerCase()}`}
              className="card-hover group relative overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6"
              style={{ boxShadow: `inset 0 1px 0 0 ${meta.accentSoft}` }}
            >
              <span
                className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl transition"
                style={{ background: meta.accentSoft, color: meta.accent }}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>

              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight">
                  {meta.title}
                </h2>
                {isAgeGated(meta.type) && (
                  <span className="age-badge">18+</span>
                )}
              </div>

              <p className="text-sm text-[var(--muted-foreground)]">
                {meta.description}
              </p>

              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)]">
                Browse {meta.title.toLowerCase()}
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </span>
            </Link>
          );
        })}
      </div>

      <p className="mt-12 max-w-2xl text-xs text-[var(--muted-foreground)]">
        nowww does not sell these goods. Orders are fulfilled by independent
        licensed merchants on the network, who remain responsible for compliance
        with applicable South African liquor and pharmacy regulations.
        Age verification is performed at handover and orders may be refused.
      </p>
    </main></AppShell>
  );
}
