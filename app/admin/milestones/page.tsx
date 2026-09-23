"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw, CheckCircle2, Circle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

type Milestone = {
  id: string;
  title: string;
  status: "done" | "partial" | "blocked";
  detail: string;
};

type Health = {
  ok: boolean;
  db: string;
  milestones?: {
    complete: number;
    total: number;
    percent: number;
    items: Milestone[];
  };
  integrations?: Record<string, boolean>;
};

export default function MilestonesPage() {
  const [data, setData] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch("/api/health", { cache: "no-store" });
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = setTimeout(() => void load(), 0);
    return () => clearTimeout(initial);
  }, []);

  const m = data?.milestones;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Milestones</h1>
          <p className="mt-1 text-muted">
            Platform completion status from live health checks. Full technical
            brief (implementation, funding, South Coast pilot) lives under{" "}
            <a href="/tech-brief" className="text-primary hover:underline">
              Tech brief
            </a>{" "}
            (temporary, public).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : (
        <>
          <div className="card-surface p-6">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-sm text-muted">Completion</p>
                <p className="text-4xl font-bold text-primary">
                  {m?.percent ?? 0}%
                </p>
                <p className="mt-1 text-sm text-muted">
                  {m?.complete ?? 0} / {m?.total ?? 0} done · DB {data?.db}
                </p>
              </div>
              <div className="h-3 w-40 overflow-hidden rounded-full bg-foreground/10">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${m?.percent ?? 0}%` }}
                />
              </div>
            </div>
          </div>

          <ul className="space-y-3">
            {(m?.items ?? []).map((item) => {
              const Icon =
                item.status === "done"
                  ? CheckCircle2
                  : item.status === "blocked"
                    ? XCircle
                    : Circle;
              const color =
                item.status === "done"
                  ? "text-primary"
                  : item.status === "blocked"
                    ? "text-danger"
                    : "text-warning";
              return (
                <li
                  key={item.id}
                  className="card-surface flex gap-4 p-5"
                >
                  <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} />
                  <div>
                    <p className="font-semibold">{item.title}</p>
                    <p className="mt-1 text-sm text-muted">{item.detail}</p>
                    <p className={`mt-2 text-xs uppercase tracking-wider ${color}`}>
                      {item.status}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>

          {data?.integrations && (
            <div className="card-surface p-5">
              <p className="mb-3 text-sm font-semibold text-muted">
                Integrations
              </p>
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                {Object.entries(data.integrations).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between rounded-lg border border-foreground/10 px-3 py-2"
                  >
                    <span className="text-muted">{k}</span>
                    <span className={v ? "text-primary" : "text-warning"}>
                      {v ? "on" : "off"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
