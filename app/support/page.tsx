"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmergencyText } from "@/components/support/emergency-notice";
import { EMERGENCY_LINE, SAFETY_NOTICE } from "@/lib/safety-notice";
import { apiFetch, useSession } from "@/lib/store";
import { AppShell } from "@/components/site/app-shell";

type Message = { id: string; authorType: string; body: string; createdAt: string };

type Case = {
  id: string; reference: string; subject: string; category: string;
  severity: string; status: string; bookingId: string | null;
  createdAt: string; resolution: string | null; resolvedAt: string | null;
  messages: Message[];
};

const LABELS: Record<string, string> = {
  NO_DRIVER: "No General was assigned",
  MERCHANT_ISSUE: "Problem with the merchant",
  DELIVERY_ISSUE: "Problem with the delivery",
  PAYMENT_ISSUE: "Payment problem",
  REFUND: "I need a refund",
  SAFETY: "Safety concern",
  LOST_ITEM: "Something was lost",
  INCORRECT_ORDER: "Wrong or missing items",
  APP_PROBLEM: "The app is not working",
  OTHER: "Something else",
};

function SupportContent({initialBookingId,initialCategory}:{initialBookingId:string;initialCategory:string}) {
  const [cases, setCases] = useState<Case[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [category, setCategory] = useState(initialCategory);
  const [subject, setSubject] = useState("");
  const [detail, setDetail] = useState("");
  const [bookingId, setBookingId] = useState(initialBookingId);
  const [reply, setReply] = useState<Record<string, string>>({});

  const fetchCases = useCallback(async () => {
    const res = await apiFetch("/api/support", { cache: "no-store" });
    if (res.status === 401) {
      setSignedOut(true);
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not load your support cases");
    setCases(data.cases ?? []);
    setCategories(data.categories ?? []);
    setSignedOut(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await fetchCases();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load your support cases");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fetchCases]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, subject, body: detail, bookingId: bookingId.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not open a support case");
      setSubject(""); setDetail(""); setBookingId("");
      await fetchCases();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open a support case");
    } finally {
      setBusy(false);
    }
  }

  async function sendReply(caseId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/support", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId, body: reply[caseId] ?? "" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send your reply");
      setReply((r) => ({ ...r, [caseId]: "" }));
      await fetchCases();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your reply");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <AppShell>
        <main id="main-content" className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading support" />
        </main>
      </AppShell>
    );
  }

  if (signedOut) {
    return (
      <AppShell>
      <main id="main-content" className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">Support</h1>
        <p className="mt-2 text-muted">Sign in to open a support case or read your existing ones.</p>
        {/* Signed out is not a reason to withhold the numbers that matter most. */}
        <p className="mt-6 text-sm text-danger" role="note"><EmergencyText text={EMERGENCY_LINE} /></p>
        <Button className="mt-6" onClick={() => { window.location.href = "/auth/sign-in?next=%2Fsupport"; }}>
          Sign in
        </Button>
      </main>
      </AppShell>
    );
  }

  return (
    <AppShell>
    <main id="main-content" className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <header>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          <LifeBuoy className="h-7 w-7 text-primary" />
          Support
        </h1>
        <p className="mt-2 text-muted">
          Tell us what went wrong. An operator reads every case and replies here.
        </p>
      </header>

      {/* Shown before the form, not after submitting, because by then it is too
          late -- and from the bundle, not the server, so no connection is needed. */}
      {category === "SAFETY" ? (
        <p className="rounded-xl border border-danger/40 bg-danger/[0.06] p-4 text-sm text-danger" role="alert">
          <EmergencyText text={SAFETY_NOTICE} />
        </p>
      ) : null}

      <section className="card-surface space-y-3 p-5">
        <h2 className="text-lg font-semibold">Open a case</h2>

        <label className="block text-sm text-muted" htmlFor="category">What is this about?</label>
        <select
          id="category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        >
          {(categories.length ? categories : Object.keys(LABELS)).map((c) => (
            <option key={c} value={c}>{LABELS[c] ?? c}</option>
          ))}
        </select>

        <label className="block text-sm text-muted" htmlFor="subject">Summary</label>
        <input
          id="subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="One line about the problem"
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        />

        <label className="block text-sm text-muted" htmlFor="detail">What happened?</label>
        <textarea
          id="detail"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={4}
          placeholder="Include anything an operator would need to help"
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
        />

        <label className="block text-sm text-muted" htmlFor="booking">Order reference (optional)</label>
        <input
          id="booking"
          value={bookingId}
          onChange={(e) => setBookingId(e.target.value)}
          placeholder="Paste it from Orders if this is about a specific order"
          className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 font-mono text-xs outline-none focus:border-primary/40"
        />

        {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}

        <Button onClick={() => void submit()} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Open case
        </Button>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Your cases</h2>
        {cases.length === 0 ? (
          <div className="card-surface p-8 text-center text-muted">You have not opened any cases.</div>
        ) : (
          cases.map((c) => (
            <article key={c.id} className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{c.subject}</h3>
                <span className="font-mono text-xs text-muted">{c.reference}</span>
              </div>
              <p className="mt-1 text-sm text-muted">
                {LABELS[c.category] ?? c.category} · {c.status.toLowerCase().replace(/_/g, " ")} ·{" "}
                {new Date(c.createdAt).toLocaleString("en-ZA")}
              </p>

              <ol className="mt-3 space-y-2">
                {c.messages.map((m) => (
                  <li key={m.id} className="rounded-xl bg-background/40 p-3 text-sm">
                    <span className="text-xs text-muted">
                      {m.authorType === "OPERATOR" ? "NOWWW" : "You"} ·{" "}
                      {new Date(m.createdAt).toLocaleString("en-ZA")}
                    </span>
                    <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                  </li>
                ))}
              </ol>

              {c.status !== "CLOSED" ? (
                <div className="mt-3 space-y-2">
                  <label className="sr-only" htmlFor={`reply-${c.id}`}>Reply</label>
                  <textarea
                    id={`reply-${c.id}`}
                    value={reply[c.id] ?? ""}
                    onChange={(e) => setReply((r) => ({ ...r, [c.id]: e.target.value }))}
                    rows={2}
                    placeholder="Add anything else"
                    className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
                  />
                  <Button variant="outline" size="sm" onClick={() => void sendReply(c.id)} disabled={busy}>
                    Reply
                  </Button>
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted">This case is closed.</p>
              )}
            </article>
          ))
        )}
      </section>
    </main>
    </AppShell>
  );
}

function ScopedSupport(){
 const search=useSearchParams();const userId=useSession(s=>s.userId);
 const bookingId=(search.get("bookingId")||"").slice(0,200);
 const requestedCategory=search.get("category")||"DELIVERY_ISSUE";
 const category=Object.hasOwn(LABELS,requestedCategory)?requestedCategory:"DELIVERY_ISSUE";
 return <SupportContent key={`${userId}:${bookingId}:${category}`} initialBookingId={bookingId} initialCategory={category}/>;
}
export default function SupportPage(){return <Suspense fallback={<p role="status" className="p-8">Opening support…</p>}><ScopedSupport/></Suspense>;}
