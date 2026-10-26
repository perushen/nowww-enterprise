"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";
import TreasuryWalletProof from "./TreasuryWalletProof";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, Wallet } from "lucide-react";

type LiveReadiness = {
  releaseReady: boolean;
  liveCheckoutAllowed: boolean;
  releaseBlockers: string[];
  checks: {
    businessWalletSignatureVerified: boolean;
    facilitatorMainnetV2Supported: boolean;
    approvedCurrentQuoteAvailable: boolean;
    paymentDatabaseAndMigrationsReadable: boolean;
  };
};
type ReceiptRow = {
  bookingId: string;
  intentId: string;
  status: string;
  transaction?: string | null;
  needsReconciliation: boolean;
  refundReview?: "NONE" | "REFUND_REVIEW" | "REFUND_DUE" | "UNVERIFIED_REFUND";
  discrepancies?: string[];
  customerChargeCents?: number;
  merchantLiabilityCents?: number;
  driverLiabilityCents?: number;
  transportHeldCents?: number;
  payoutReleaseAuthorized: false;
};
type FiatCoverage = {
  id: string; intentId: string; coveredCents: number; source: string;
  fundingReference: string; evidenceSha256: string;
  verifiedBy: string; verifiedAt: string;
  approvedBy: string | null; approvedAt: string | null;
  revokedAt: string | null; revokedBy: string | null;
};
const rand = (n: number | undefined) => typeof n === "number"
  ? (n / 100).toLocaleString("en-ZA", { style: "currency", currency: "ZAR" }) : "—";

export default function AdminUSDCReconciliation() {
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [readiness, setReadiness] = useState<LiveReadiness | null>(null);
  const [readinessError, setReadinessError] = useState(false);
  const [coverage, setCoverage] = useState<FiatCoverage[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reloadReadiness = useCallback(async () => {
    try {
      const res = await apiFetch("/api/admin/x402-mainnet/readiness", { cache: "no-store" });
      if (!res.ok) throw new Error("Readiness unavailable");
      const data: LiveReadiness = await res.json();
      if (!data?.checks || !Array.isArray(data.releaseBlockers))
        throw new Error("Invalid readiness response");
      setReadiness(data);
      setReadinessError(false);
    } catch {
      setReadiness(null);
      setReadinessError(true);
    }
  }, []);

  const reload = useCallback(async () => {
    setError(null);
    const [receipt, fiat] = await Promise.all([
      apiFetch("/api/admin/x402-mainnet/reconciliation", { cache: "no-store" }),
      apiFetch("/api/admin/x402-mainnet/fiat-coverage", { cache: "no-store" }),
    ]);
    if (!receipt.ok || !fiat.ok) throw new Error("Access to the private payment ledgers was refused or unavailable.");
    const result = await receipt.json();
    const liquidity = await fiat.json();
    if (!Array.isArray(result.rows) || !Array.isArray(liquidity.rows))
      throw new Error("Unexpected financial reconciliation response.");
    setRows(result.rows);
    setCoverage(liquidity.rows);
  }, []);

  useEffect(() => { void reloadReadiness(); }, [reloadReadiness]);

  useEffect(() => {
    let mounted = true;
    void reload().catch(e => { if (mounted) setError(e instanceof Error ? e.message : "Could not read settlement records."); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [reload]);

  async function recover(intentId: string) {
    if (busy) return;
    setBusy(intentId); setNotice(null); setError(null);
    try {
      const res = await apiFetch("/api/admin/x402-mainnet/reconciliation", {
        method: "POST", body: JSON.stringify({ intentId }),
      });
      const json = await res.json();
      if (!res.ok || json.confirmed !== true) {
        setNotice("No independently final original transfer established. Do not request another payment.");
      } else {
        setNotice("Original transfer reconciled; review the booking and ZAR ledger.");
      }
      await reload();
    } catch {
      setError("Recovery remains uncertain. Investigate the existing transaction; do not retry settlement.");
    } finally {
      setBusy(null);
    }
  }

  const exceptions = rows.filter(row => row.needsReconciliation);
  const awaitingCoverage = rows.filter(row => row.status === "PAID" &&
    !coverage.some(f => f.intentId === row.intentId &&
      f.approvedAt && !f.revokedAt && f.approvedBy !== f.verifiedBy));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted"><Wallet className="h-4 w-4"/> Base mainnet · NOWWW Treasury</div>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">USDC payment reconciliation</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted">
            Trace signed payments from Circle USDC on Base through the booking ledger and then into ZAR merchant and General liabilities.
            This screen never transfers money or retries a signed payment.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => {
          setLoading(true); void reload().catch(e => setError(e instanceof Error ? e.message : "Refresh failed."))
            .finally(() => setLoading(false));
        }} disabled={loading}><RefreshCw className="h-4 w-4"/> Refresh</Button>
      </div>
      <TreasuryWalletProof />
      <section aria-label="x402 live checkout readiness" className="card-surface space-y-4 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Live checkout activation checks</h2>
            <p className="text-sm text-muted">Read-only diagnostics. No wallet signing, charging, database mutation or facilitator settlement occurs here.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void reloadReadiness()}>Recheck</Button>
        </div>
        <p className="text-sm font-semibold" role="status">
          {readiness?.liveCheckoutAllowed === true ? "Release approval recorded" : "Live customer payments disabled"}
        </p>
        {readinessError && <p role="alert" className="text-sm text-danger">Preflight check could not be completed. Do not enable payments.</p>}
        {readiness && <div className="grid gap-2 sm:grid-cols-2">
          {([
            ["Business wallet signed challenge", readiness.checks.businessWalletSignatureVerified],
            ["Production facilitator supports Base v2", readiness.checks.facilitatorMainnetV2Supported],
            ["Approved live USDC/ZAR reference", readiness.checks.approvedCurrentQuoteAvailable],
            ["Mainnet payment database migration", readiness.checks.paymentDatabaseAndMigrationsReadable],
          ] as Array<[string, boolean]>).map(([label, ok]) => <p key={label} className="text-sm">
            <span aria-hidden="true">{ok ? "✓" : "×"}</span> {label} — {ok ? "verified in this check" : "not verified"}
          </p>)}
        </div>}
        {readiness?.releaseBlockers?.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          {readiness.releaseBlockers.map((reason, i) => <li key={i}>{reason}</li>)}
        </ul> : null}
      </section>
      <div role="note" className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-4 text-sm">
        <div className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0"/>
          <p><strong>Customer funds are not automatically available ZAR.</strong> A final onchain receipt establishes what NOWWW received.
            Merchant/driver payouts remain held until the order is complete and separately reviewed treasury liquidity is documented and approved by two different operators.</p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Payment intents reviewed", rows.length],
          ["Reconciliation exceptions", exceptions.length],
          ["Refunds needing review", rows.filter(row => row.refundReview && row.refundReview !== "NONE").length],
          ["Paid, pending fiat evidence", awaitingCoverage.length],
        ].map(([label,value])=>(
          <div key={label} className="rounded-2xl border border-foreground/10 p-4">
            <p className="text-sm text-muted">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p>
          </div>
        ))}
      </div>
      {loading && <p role="status" className="text-sm text-muted">Reading settlement ledger…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Original payments</h2>
        {!rows.length && !loading ? <p className="card-surface p-6 text-sm text-muted">No mainnet payments recorded in this environment.</p> : null}
        <div className="space-y-3">
          {rows.map(row => (
            <article key={row.intentId} className="card-surface space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Order {row.bookingId}</p>
                  <p className="mt-1 text-xs text-muted break-all">Intent {row.intentId}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs">
                  {row.needsReconciliation ? <AlertTriangle className="h-4 w-4 text-warning"/> :
                    <CheckCircle2 className="h-4 w-4 text-primary"/>}
                  {row.status}
                </span>
              </div>
              {row.refundReview && row.refundReview !== "NONE" &&
                <div role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm">
                  <strong>Refund review: {row.refundReview.replaceAll("_"," ").toLowerCase()}</strong>
                  <p className="mt-1 text-muted">Confirm the original receipt, customer entitlement and a separate onchain return before marking funds refunded. No USDC is transferred from this screen.</p>
                </div>}
              {row.discrepancies?.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-warning">
                {row.discrepancies.map((reason,i)=><li key={i}>{reason}</li>)}
              </ul> : null}
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div><dt className="text-muted">Customer charge</dt><dd>{rand(row.customerChargeCents)}</dd></div>
                <div><dt className="text-muted">Merchant liability</dt><dd>{rand(row.merchantLiabilityCents)}</dd></div>
                <div><dt className="text-muted">General liability</dt><dd>{rand(row.driverLiabilityCents)}</dd></div>
              </dl>
              {row.transaction ? <p className="break-all text-xs text-muted">Transaction: {row.transaction}</p> : <p className="text-xs text-muted">No confirmed transaction hash saved.</p>}
              {row.needsReconciliation && (row.refundReview === undefined || row.refundReview === "NONE" || row.status !== "PAID" || Boolean(row.discrepancies?.length)) && (
                <Button size="sm" variant="outline" disabled={busy !== null}
                  onClick={() => void recover(row.intentId)}>
                  {busy === row.intentId ? "Checking original…" : "Check original chain payment"}
                </Button>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Fiat liquidity approvals</h2>
        <p className="text-sm text-muted">These are human-reviewed attestations, not proof from a bank API. Funding evidence must be inspected before another authorised operator approves it.</p>
        {!coverage.length ? <p className="card-surface p-6 text-sm text-muted">No fiat conversion or treasury prefunding evidence recorded.</p> :
          <div className="grid gap-3 lg:grid-cols-2">
            {coverage.map(item => <article key={item.id} className="card-surface space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><strong>{rand(item.coveredCents)}</strong>
                <span>{item.revokedAt ? "Revoked" : item.approvedAt ? "Two-person approved" : "Awaiting second approval"}</span></div>
              <p className="break-all text-xs text-muted">Funding reference: {item.fundingReference}</p>
              <p className="text-xs text-muted">{item.source.replaceAll("_"," ")} · Received by {item.verifiedBy}</p>
              {item.approvedBy && <p className="text-xs text-muted">Second reviewer: {item.approvedBy}</p>}
              <p className="break-all text-xs text-muted">Evidence digest: {item.evidenceSha256}</p>
            </article>)}
          </div>}
      </section>
    </div>
  );
}
