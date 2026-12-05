"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Flag,
  Loader2,
  MapPin,
  RefreshCw,
  Shield,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ACCESS_CONTROL,
  ARCHITECTURE,
  CODE_MILESTONES,
  FUNDING,
  IMPLEMENTATION_PLAN,
  PILOT_MOTIVATION,
  TECH_BRIEF_META,
} from "@/lib/tech-brief";
import { cn, formatZar } from "@/lib/utils";

type TabId =
  | "overview"
  | "architecture"
  | "milestones"
  | "implementation"
  | "funding"
  | "pilot"
  | "access";

const TABS: { id: TabId; label: string; icon: typeof FileText }[] = [
  { id: "overview", label: "Overview", icon: FileText },
  { id: "architecture", label: "Architecture", icon: Shield },
  { id: "milestones", label: "Milestones", icon: Flag },
  { id: "implementation", label: "Implementation", icon: Clock },
  { id: "funding", label: "Funding", icon: Wallet },
  { id: "pilot", label: "South Coast pilot", icon: MapPin },
  { id: "access", label: "Access control", icon: Shield },
];

type Health = {
  ok: boolean;
  db: string;
  enterprise?: {
    ready?: boolean;
    adminLocked?: boolean;
    stripeWebhookConfigured?: boolean;
    gaps?: string[];
  };
  integrations?: Record<string, boolean>;
  milestones?: {
    complete: number;
    total: number;
    percent: number;
    items: Array<{
      id: string;
      title: string;
      status: string;
      detail: string;
    }>;
  };
};

function StatusDot({ status }: { status: string }) {
  if (status === "done")
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />;
  if (status === "partial")
    return <Circle className="h-4 w-4 shrink-0 text-warning" />;
  return <Circle className="h-4 w-4 shrink-0 text-muted" />;
}

export function TechBriefView() {
  const [tab, setTab] = useState<TabId>("overview");
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      setHealth(await res.json());
    } finally {
      setLoading(false);
    }
  }

  // The first fetch runs from mount without a synchronous setState: loading
  // already starts true, and the manual refresh button reuses load().
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        const data = await res.json();
        if (!cancelled) setHealth(data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const codeDone = useMemo(
    () => CODE_MILESTONES.filter((m) => m.status === "done").length,
    [],
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warning">
              Temporary
            </span>
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              Public access
            </span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            {TECH_BRIEF_META.title}
          </h1>
          <p className="mt-1 text-sm text-muted">
            v{TECH_BRIEF_META.version} · {TECH_BRIEF_META.updated} ·{" "}
            {TECH_BRIEF_META.classification}
          </p>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Full technical documentation, live milestones, implementation plan,
            funding envelope, and motivation for piloting the unserved KZN South
            Coast corridor (Umkomaas to Transkei). Temporary page - archive when
            no longer needed.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh health
        </Button>
      </div>

      {/* Live status strip */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted">
            Platform
          </p>
          <p className="mt-1 text-lg font-bold text-primary">
            {health?.enterprise?.ready ? "Pilot ready" : "Degraded / setup"}
          </p>
          <p className="mt-0.5 text-xs text-muted">DB {health?.db ?? "…"}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted">
            Runtime milestones
          </p>
          <p className="mt-1 text-lg font-bold">
            {health?.milestones?.percent ?? "—"}%
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {health?.milestones?.complete ?? 0}/
            {health?.milestones?.total ?? 0} live checks
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted">
            Code milestones
          </p>
          <p className="mt-1 text-lg font-bold">
            {codeDone}/{CODE_MILESTONES.length}
          </p>
          <p className="mt-0.5 text-xs text-muted">done / partial / planned</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-[11px] uppercase tracking-wide text-muted">
            Pilot funding (base)
          </p>
          <p className="mt-1 text-lg font-bold text-primary">
            {formatZar(FUNDING.summaryTotal.base)}
          </p>
          <p className="mt-0.5 text-xs text-muted">{FUNDING.horizon}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-foreground/10 pb-3">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition",
              tab === id
                ? "bg-primary text-primary-foreground"
                : "bg-foreground/[0.04] text-muted hover:bg-foreground/[0.08] hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {loading && !health ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : (
        <div className="space-y-6">
          {tab === "overview" && (
            <>
              <Section title="Purpose">
                <p>
                  nowww is a multi-vertical super-app for South Africa:
                  customers order rides, food, parcels and licensed 18+ goods;
                  <strong className="text-foreground"> Generals </strong>
                  fulfil trips and deliveries; merchants supply catalogue.
                  This brief is the source of truth for technical state, pilot
                  design, and funding for the South Coast corridor.
                </p>
              </Section>
              <Section title="Product status (honest)">
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
                  <li>
                    <span className="text-primary">Pilot-ready:</span> join
                    flows, bookings, payments (Stripe + webhook), maps, OTP
                    handover, admin, Generals job lifecycle.
                  </li>
                  <li>
                    <span className="text-warning">Not open-public yet:</span>{" "}
                    document verification is self-attested; SMS/push job alerts
                    not productionised; mobile stores not submitted.
                  </li>
                  <li>
                    Branding uses <strong className="text-foreground">Generals</strong>{" "}
                    (not competitor-derived field titles). Competitor names are
                    excluded from product marketing.
                  </li>
                </ul>
              </Section>
              <Section title="Corridor focus">
                <p>
                  Pilot geography:{" "}
                  <strong className="text-foreground">
                    {TECH_BRIEF_META.corridor}
                  </strong>
                  . Hub towns first (Port Shepstone, Margate, Scottburgh,
                  Umkomaas), then linear expansion toward the Transkei border.
                </p>
              </Section>
              {health?.enterprise?.gaps && health.enterprise.gaps.length > 0 && (
                <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 p-4">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-warning">
                    <AlertTriangle className="h-4 w-4" />
                    Live gaps
                  </p>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-amber-100/80">
                    {health.enterprise.gaps.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {tab === "architecture" && (
            <>
              <Section title="Stack">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-foreground/10 text-muted">
                        <th className="py-2 pr-4 font-medium">Layer</th>
                        <th className="py-2 font-medium">Technology</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ARCHITECTURE.stack.map((row) => (
                        <tr
                          key={row.layer}
                          className="border-b border-foreground/5"
                        >
                          <td className="py-2.5 pr-4 font-medium text-foreground">
                            {row.layer}
                          </td>
                          <td className="py-2.5 text-muted">{row.tech}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
              <Section title="Domain model">
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
                  {ARCHITECTURE.domains.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </Section>
              <Section title="Security posture">
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
                  {ARCHITECTURE.security.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </Section>
              <Section title="Key routes">
                <div className="grid gap-2 font-mono text-xs text-muted sm:grid-cols-2">
                  {[
                    "/ · /join · /onboard/*",
                    "/ride · /order · /track/[id]",
                    "/driver (Generals) · /merchant · /customer",
                    "/tech-brief (this doc) · /admin",
                    "POST /api/bookings · /api/drivers/jobs",
                    "POST /api/bookings/[id]/otp · /api/webhooks/stripe",
                  ].map((r) => (
                    <div
                      key={r}
                      className="rounded-lg border border-foreground/10 bg-background/30 px-3 py-2"
                    >
                      {r}
                    </div>
                  ))}
                </div>
              </Section>
            </>
          )}

          {tab === "milestones" && (
            <>
              <Section title="Code & product milestones">
                <ul className="space-y-2">
                  {CODE_MILESTONES.map((m) => (
                    <li
                      key={m.id}
                      className="flex gap-3 rounded-xl border border-foreground/10 bg-foreground/[0.02] px-4 py-3"
                    >
                      <StatusDot status={m.status} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs tabular-nums text-muted">
                            #{m.id}
                          </span>
                          <p className="text-sm font-medium text-foreground">
                            {m.title}
                          </p>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                              m.status === "done" &&
                                "bg-primary/15 text-primary",
                              m.status === "partial" &&
                                "bg-amber-400/15 text-warning",
                              m.status === "planned" &&
                                "bg-zinc-500/15 text-muted",
                            )}
                          >
                            {m.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {m.evidence}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Live runtime checks (/api/health)">
                <ul className="space-y-2">
                  {(health?.milestones?.items || []).map((m) => (
                    <li
                      key={m.id}
                      className="flex gap-3 rounded-xl border border-foreground/10 px-4 py-3"
                    >
                      <StatusDot
                        status={
                          m.status === "done"
                            ? "done"
                            : m.status === "partial"
                              ? "partial"
                              : "planned"
                        }
                      />
                      <div>
                        <p className="text-sm font-medium">{m.title}</p>
                        <p className="text-xs text-muted">{m.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </Section>
            </>
          )}

          {tab === "implementation" && (
            <>
              {IMPLEMENTATION_PLAN.phases.map((phase) => (
                <Section
                  key={phase.id}
                  title={`Phase ${phase.id}: ${phase.name}`}
                >
                  <p className="mb-3 text-xs font-medium uppercase tracking-wide text-primary">
                    Weeks {phase.weeks}
                  </p>
                  <p className="mb-2 text-sm font-semibold text-foreground">
                    Outcomes
                  </p>
                  <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm text-muted">
                    {phase.outcomes.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                  <p className="mb-2 text-sm font-semibold text-foreground">
                    Engineering
                  </p>
                  <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
                    {phase.engineering.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </Section>
              ))}
            </>
          )}

          {tab === "funding" && (
            <>
              <Section title="Funding envelope (indicative ZAR)">
                <p className="mb-4 text-sm text-muted">
                  {FUNDING.horizon} · {FUNDING.corridor}. Figures are planning
                  ranges for investor / grant discussions - not audited quotes.
                </p>
                <div className="mb-6 grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      ["Low", FUNDING.summaryTotal.low],
                      ["Base", FUNDING.summaryTotal.base],
                      ["High", FUNDING.summaryTotal.high],
                    ] as const
                  ).map(([label, amount]) => (
                    <div
                      key={label}
                      className={cn(
                        "rounded-2xl border p-4",
                        label === "Base"
                          ? "border-primary/30 bg-primary/10"
                          : "border-foreground/10 bg-foreground/[0.02]",
                      )}
                    >
                      <p className="text-xs text-muted">{label}</p>
                      <p className="mt-1 text-xl font-bold tracking-tight">
                        {formatZar(amount)}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-foreground/10 text-muted">
                        <th className="py-2 pr-3 font-medium">Category</th>
                        <th className="py-2 pr-3 font-medium">Base ZAR</th>
                        <th className="py-2 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {FUNDING.lineItems.map((row) => (
                        <tr
                          key={row.category}
                          className="border-b border-foreground/5 align-top"
                        >
                          <td className="py-2.5 pr-3 font-medium text-foreground">
                            {row.category}
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums text-primary">
                            {formatZar(row.base)}
                          </td>
                          <td className="py-2.5 text-xs text-muted">
                            {row.notes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
              <Section title="Use of funds (base case)">
                <ul className="space-y-2">
                  {FUNDING.useOfFundsPct.map((u) => (
                    <li key={u.label}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{u.label}</span>
                        <span className="tabular-nums text-muted">
                          {u.pct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${u.pct}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Funding gates">
                <ul className="space-y-3">
                  {FUNDING.milestonesFunding.map((g) => (
                    <li
                      key={g.gate}
                      className="rounded-xl border border-foreground/10 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          {g.gate}
                        </p>
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">
                          {g.amount}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">{g.trigger}</p>
                    </li>
                  ))}
                </ul>
              </Section>
            </>
          )}

          {tab === "pilot" && (
            <>
              <Section title="Why this corridor">
                <p className="mb-3 text-sm text-muted">
                  <strong className="text-foreground">
                    {PILOT_MOTIVATION.corridorName}
                  </strong>{" "}
                  is under-served by multi-vertical networks that concentrate in
                  metros. nowww can own density here first.
                </p>
                <p className="mb-2 text-sm font-semibold text-foreground">Towns</p>
                <div className="mb-4 flex flex-wrap gap-2">
                  {PILOT_MOTIVATION.towns.map((t) => (
                    <span
                      key={t}
                      className="rounded-full border border-foreground/10 bg-foreground/[0.03] px-2.5 py-1 text-xs text-muted"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </Section>
              <Section title="Unserved market motivation">
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
                  {PILOT_MOTIVATION.whyUnserved.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Section>
              <Section title="Opportunity">
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
                  {PILOT_MOTIVATION.opportunity.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              </Section>
              <Section title="Risks & mitigations">
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
                  {PILOT_MOTIVATION.risks.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </Section>
              <Section title="Success metrics (Phase A)">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-foreground/10 text-muted">
                        <th className="py-2 pr-4 font-medium">Metric</th>
                        <th className="py-2 font-medium">Target</th>
                      </tr>
                    </thead>
                    <tbody>
                      {PILOT_MOTIVATION.successMetrics.map((m) => (
                        <tr
                          key={m.metric}
                          className="border-b border-foreground/5"
                        >
                          <td className="py-2.5 pr-4 text-foreground">{m.metric}</td>
                          <td className="py-2.5 text-primary">{m.target}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            </>
          )}

          {tab === "access" && (
            <>
              <Section title="Access (public - temporary)">
                <p className="mb-3 text-sm text-muted">
                  Path:{" "}
                  <code className="rounded bg-foreground/10 px-1.5 py-0.5 text-primary">
                    {ACCESS_CONTROL.path}
                  </code>
                </p>
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted">
                  {ACCESS_CONTROL.firewall.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </Section>
              <Section title="How to open this brief">
                <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
                  <li>
                    Open{" "}
                    <code className="text-primary">/tech-brief</code> - no
                    sign-in required.
                  </li>
                  <li>
                    Ops console remains gated at{" "}
                    <code className="text-primary">/admin</code> for allowlisted
                    emails only.
                  </li>
                  <li>
                    When archived: remove{" "}
                    <code className="text-muted">app/tech-brief</code>,{" "}
                    <code className="text-muted">
                      components/tech-brief
                    </code>
                    , <code className="text-muted">lib/tech-brief.ts</code>,
                    and the admin nav link.
                  </li>
                </ol>
              </Section>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card-surface space-y-3 p-5 sm:p-6">
      <h2 className="text-lg font-bold tracking-tight text-foreground">{title}</h2>
      <div className="text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}
