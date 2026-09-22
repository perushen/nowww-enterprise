"use client";

import { ThemeSelector } from "@/components/theme/theme-provider";
import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { Logo } from "@/components/site/logo";
import { cn } from "@/lib/utils";

export function OnboardingShell({
  roleLabel,
  accent = "var(--accent)",
  steps,
  step,
  title,
  subtitle,
  children,
  footer,
}: {
  roleLabel: string;
  accent?: string;
  steps: string[];
  step: number;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  void accent;
  const progress = ((step + 1) / steps.length) * 100;

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] text-foreground">
      <header className="border-b border-foreground/10">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4 sm:h-16 sm:px-6">
          <Link
            href="/join"
            className="inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Portals
          </Link>
          <Logo height={28} href="/" /><ThemeSelector />
          <span
            className="hidden sm:inline rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ background: "var(--intent)", color: "var(--accent)" }}
          >
            {roleLabel}
          </span>
        </div>
        <div className="h-1 w-full bg-foreground/5">
          <div
            className="h-full transition-all duration-300 ease-out"
            style={{ width: `${progress}%`, background: "var(--accent)" }}
          />
        </div>
      </header>

      {/* A <main>, not a div. Onboarding deliberately omits the site navigation --
          a focused flow should not offer six ways out mid-signup -- but that is
          no reason to leave a screen reader without a main region, or to point
          "Skip to content" at something that is not one. */}
      <main id="main-content" className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {/* Step pills */}
        <div className="mb-8 flex flex-wrap gap-2">
          {steps.map((label, i) => {
            const done = i < step;
            const active = i === step;
            return (
              <div
                key={label}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium",
                  done && "bg-primary/15 text-primary",
                  active && "bg-foreground/10 text-foreground",
                  !done && !active && "bg-foreground/[0.03] text-muted",
                )}
              >
                {done ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <span className="tabular-nums opacity-70">{i + 1}</span>
                )}
                <span className="hidden sm:inline">{label}</span>
              </div>
            );
          })}
        </div>

        <div className="mb-8">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            Step {step + 1} of {steps.length}
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted sm:text-base">
              {subtitle}
            </p>
          )}
        </div>

        <div className="card-surface p-5 sm:p-7">{children}</div>

        {footer && <div className="mt-6">{footer}</div>}

        <p className="mt-8 text-center text-[11px] leading-relaxed text-muted">
          Review your details before finishing. Availability and approval depend on your account and location.
        </p>
      </main>
    </div>
  );
}
