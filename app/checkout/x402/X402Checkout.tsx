"use client";

import Link from "next/link";
import { x402LoginRedirectForOrder } from "@/lib/x402-login-return";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { Button, buttonClassName } from "@/components/ui/button";
import { apiFetch, useSession } from "@/lib/store";

const NETWORK = "eip155:84532";
const ASSET = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^0x[0-9a-fA-F]{64}$/;
const STATUSES = ["PREPARED", "VERIFYING", "SETTLING", "UNKNOWN", "SETTLED", "PAID", "REJECTED"] as const;
type Status = typeof STATUSES[number];
type Requirements = {
  scheme: "exact"; network: typeof NETWORK; amount: string; asset: string; payTo: string; maxTimeoutSeconds: number;
  extra: { name: "USDC"; version: "2"; paymentFlow: "upfront"; assetTransferMethod: "eip3009" };
};
type Attempt = {
  id: string; status: Status; amountCents: number; atomicAmount: string; asset: string; network: typeof NETWORK;
  payTo: string; expiresAt: string; nonce: string; requirements: Requirements;
  required: { x402Version: 2; resource: { url: string; description?: string; mimeType?: string }; accepts: Requirements[] };
  rate: { atomicNumerator: string; zarMinorDenominator: string; source: string; observedAt: string; expiresAt: string };
  transaction?: string | null; detail?: string | null;
};
type Snapshot = { bookingId: string; amountCents: number; currency: "ZAR"; mode: "test"; available: boolean; reason?: string; attempt: Attempt | null };
type WalletProvider = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const identity = () => { const state = useSession.getState(); return JSON.stringify([state.userId, state.email, state.role]); };
const money = (amount: number) => (amount / 100).toLocaleString("en-ZA", { style: "currency", currency: "ZAR" });
const tokenAmount = (amount: string) => {
  const digits = amount.padStart(7, "0");
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`;
};
const reviewedTerms = (attempt: Attempt) => JSON.stringify([attempt.id, attempt.amountCents, attempt.atomicAmount, attempt.asset, attempt.network, attempt.payTo, attempt.expiresAt, attempt.nonce, attempt.required.resource.url, attempt.requirements.maxTimeoutSeconds, attempt.rate.atomicNumerator, attempt.rate.zarMinorDenominator, attempt.rate.source, attempt.rate.observedAt, attempt.rate.expiresAt]);
const checkedRequirements = (raw: unknown, attempt: Record<string, unknown>) => {
  if (!object(raw) || raw.scheme !== "exact" || raw.network !== NETWORK || raw.asset !== ASSET || raw.amount !== attempt.atomicAmount || raw.payTo !== attempt.payTo || !Number.isSafeInteger(raw.maxTimeoutSeconds) || Number(raw.maxTimeoutSeconds) < 1 || Number(raw.maxTimeoutSeconds) > 300 || !object(raw.extra) || raw.extra.name !== "USDC" || raw.extra.version !== "2" || raw.extra.paymentFlow !== "upfront" || raw.extra.assetTransferMethod !== "eip3009") throw new Error("The test payment terms could not be verified. Check the saved payment before continuing.");
};

/** Only validated server terms can reach the wallet. This is not payment authorization. */
export function readX402Snapshot(raw: unknown, bookingId: string, origin: string): Snapshot {
  if (!object(raw) || raw.bookingId !== bookingId || !Number.isSafeInteger(raw.amountCents) || Number(raw.amountCents) <= 0 || raw.currency !== "ZAR" || raw.mode !== "test" || typeof raw.available !== "boolean" || (raw.reason !== undefined && typeof raw.reason !== "string") || !(raw.attempt === null || object(raw.attempt))) throw new Error("The saved test payment could not be verified. Read its status again.");
  const attempt = raw.attempt;
  if (attempt !== null) {
    if (typeof attempt.id !== "string" || !attempt.id || !STATUSES.includes(attempt.status as Status) || attempt.amountCents !== raw.amountCents || typeof attempt.atomicAmount !== "string" || !/^[1-9][0-9]{0,77}$/.test(attempt.atomicAmount) || attempt.asset !== ASSET || attempt.network !== NETWORK || typeof attempt.payTo !== "string" || !ADDRESS.test(attempt.payTo) || /^0x0{40}$/i.test(attempt.payTo) || typeof attempt.expiresAt !== "string" || !Number.isFinite(Date.parse(attempt.expiresAt)) || typeof attempt.nonce !== "string" || !NONCE.test(attempt.nonce) || !object(attempt.required) || attempt.required.x402Version !== 2 || !object(attempt.required.resource) || typeof attempt.required.resource.url !== "string" || !Array.isArray(attempt.required.accepts) || attempt.required.accepts.length !== 1 || (attempt.transaction != null && (typeof attempt.transaction !== "string" || !NONCE.test(attempt.transaction))) || (attempt.detail != null && typeof attempt.detail !== "string")) throw new Error("The saved test payment contains unverified terms. Do not sign another payment.");
    const resource = new URL(attempt.required.resource.url);
    if (resource.origin !== origin || resource.pathname !== "/api/checkout/x402" || resource.searchParams.get("bookingId") !== bookingId || resource.searchParams.getAll("bookingId").length !== 1 || [...resource.searchParams.keys()].some(key => key !== "bookingId") || resource.username || resource.password || resource.hash) throw new Error("The payment request does not match this order. Do not approve it.");
    if (BigInt(attempt.atomicAmount) > BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff")) throw new Error("The token amount is outside the supported test payment range.");
    checkedRequirements(attempt.requirements, attempt);
    checkedRequirements(attempt.required.accepts[0], attempt);
    const rate = attempt.rate;
    if (!object(rate) || typeof rate.atomicNumerator !== "string" || !/^[1-9][0-9]{0,77}$/.test(rate.atomicNumerator) || typeof rate.zarMinorDenominator !== "string" || !/^[1-9][0-9]{0,77}$/.test(rate.zarMinorDenominator) || typeof rate.source !== "string" || !rate.source.trim() || rate.source.length > 200 || typeof rate.observedAt !== "string" || !Number.isFinite(Date.parse(rate.observedAt)) || typeof rate.expiresAt !== "string" || !Number.isFinite(Date.parse(rate.expiresAt)) || Date.parse(rate.observedAt) >= Date.parse(rate.expiresAt) || Date.parse(attempt.expiresAt) > Date.parse(rate.expiresAt) || ((BigInt(Number(raw.amountCents)) * BigInt(rate.atomicNumerator) + BigInt(rate.zarMinorDenominator) - BigInt(1)) / BigInt(rate.zarMinorDenominator)).toString() !== attempt.atomicAmount) throw new Error("The test conversion does not match the saved payment. Do not approve it.");
  }
  return raw as Snapshot;
}

export default function X402Checkout() {
  const params = useSearchParams();
  const bookingId = params.get("bookingId") || "";
  const userId = useSession(state => state.userId), email = useSession(state => state.email), role = useSession(state => state.role);
  const owner = JSON.stringify([userId, email, role]);
  return <OwnedCheckout key={JSON.stringify([owner, bookingId])} bookingId={bookingId} owner={owner} userId={userId} />;
}

function OwnedCheckout({ bookingId, owner, userId }: { bookingId: string; owner: string; userId: string }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [walletPresent, setWalletPresent] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const active = useRef(true), generation = useRef(0), working = useRef(false), request = useRef<AbortController | null>(null);
  const signedInView = useRef(false);
  const originalTerms = useRef<string | null>(null);
  const markerKey = `nowww-x402-submitted:${userId}:${bookingId}`;
  const endpoint = `/api/checkout/x402?bookingId=${encodeURIComponent(bookingId)}`;
  const current = useCallback((run: number) => active.current && generation.current === run && identity() === owner, [owner]);
  const retirePending = useCallback(() => { generation.current++; request.current?.abort(); }, []);
  const marker = useCallback((write?: boolean) => {
    try {
      if (write === true) sessionStorage.setItem(markerKey, "submitted");
      if (write === false) sessionStorage.removeItem(markerKey);
      return sessionStorage.getItem(markerKey) === "submitted";
    } catch { return false; }
  }, [markerKey]);
  const accept = useCallback((raw: unknown) => {
    const parsed = readX402Snapshot(raw, bookingId, window.location.origin);
    if (originalTerms.current !== null && (!parsed.attempt || reviewedTerms(parsed.attempt) !== originalTerms.current)) throw new Error("The saved payment terms changed after review. Check the original order before taking another action.");
    if (parsed.attempt) originalTerms.current = reviewedTerms(parsed.attempt);
    setSnapshot(parsed);
    if (parsed.attempt?.status === "PAID" || parsed.attempt?.status === "REJECTED") { signedInView.current = false; marker(false); setUncertain(false); }
    else if (parsed.attempt && parsed.attempt.status !== "PREPARED") setUncertain(true);
    else setUncertain(marker() || signedInView.current);
    return parsed;
  }, [bookingId, marker]);
  const load = useCallback(async () => {
    if (!userId || !bookingId || working.current || !active.current) return;
    const run = ++generation.current, controller = new AbortController(); request.current?.abort(); request.current = controller;
    working.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(endpoint, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
      if (!current(run)) return;
      if (response.status === 401 || response.status === 403) { setSnapshot(null); setError("Sign in again to view this order’s payment. No wallet action was sent."); return; }
      const data: unknown = await response.json();
      if (!current(run)) return;
      if (!response.ok) throw new Error(object(data) && typeof data.error === "string" ? data.error : "The saved payment could not be loaded.");
      accept(data);
    } catch (failure) {
      if (current(run)) { setUncertain(true); setError(failure instanceof Error ? failure.message : "The payment status could not be checked. Do not pay again yet."); }
    } finally { if (current(run)) { working.current = false; setBusy(false); setLoading(false); } }
  }, [userId, bookingId, endpoint, current, accept]);
  useEffect(() => {
    active.current = true;
    queueMicrotask(() => {
      if (!active.current) return;
      setWalletPresent(Boolean((window as Window & { ethereum?: WalletProvider }).ethereum?.request));
      setUncertain(marker());
      if (userId && bookingId) void load(); else setLoading(false);
    });
    const reconnect = () => { if (!working.current) void load(); };
    window.addEventListener("online", reconnect);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { active.current = false; retirePending(); window.removeEventListener("online", reconnect); window.clearInterval(clock); };
  }, [load, userId, bookingId, marker, retirePending]);

  async function prepare() {
    if (!snapshot?.available || snapshot.attempt || uncertain || working.current || identity() !== owner) return;
    const run = ++generation.current, controller = new AbortController(); request.current = controller;
    working.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/checkout/x402", { method: "POST", body: JSON.stringify({ bookingId }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
      if (!current(run)) return;
      if (response.status === 401 || response.status === 403) { setSnapshot(null); setError("Sign in again before reviewing this order’s payment."); return; }
      const data: unknown = await response.json();
      if (!current(run)) return;
      if (!response.ok && response.status !== 402) throw new Error(object(data) && typeof data.error === "string" ? data.error : "The payment review was not confirmed. Read its saved status.");
      const saved = readX402Snapshot(data, bookingId, window.location.origin);
      if (response.status === 402 && saved.attempt?.status !== "PREPARED") throw new Error("The saved payment review is not ready for wallet approval. Read its status.");
      accept(saved); setNotice("Review these exact test payment terms before opening your wallet.");
    } catch (failure) { if (current(run)) { setUncertain(true); setError(failure instanceof Error ? failure.message : "The payment review could not be confirmed. Read the saved status before continuing."); } }
    finally { if (current(run)) { working.current = false; setBusy(false); } }
  }

  async function approve() {
    const attempt = snapshot?.attempt;
    if (!snapshot?.available || !attempt || attempt.status !== "PREPARED" || uncertain || working.current || Date.parse(attempt.expiresAt) <= Date.now() || identity() !== owner) return;
    const provider = (window as Window & { ethereum?: WalletProvider }).ethereum;
    if (!provider?.request) { setWalletPresent(false); setError("No compatible wallet was found in this browser. You can still read this order’s status."); return; }
    const run = ++generation.current;
    working.current = true; setBusy(true); setError(""); setNotice("Review the approval in your wallet. Only Base Sepolia test USDC is supported.");
    let signed = false;
    try {
      readX402Snapshot(snapshot, bookingId, window.location.origin);
      const chain = await provider.request({ method: "eth_chainId" });
      if (!current(run)) return;
      if (chain !== "0x14a34") throw new Error("Select Base Sepolia in your wallet, then review this test payment again. No network change was requested.");
      const accounts = await provider.request({ method: "eth_requestAccounts" });
      if (!current(run)) return;
      if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || !ADDRESS.test(accounts[0])) throw new Error("A valid wallet account was not provided. No payment was submitted.");
      if (Date.parse(attempt.expiresAt) <= Date.now()) throw new Error("These payment terms expired before signing. Check the saved order; do not approve expired terms.");
      const from = accounts[0];
      const authorization = { from, to: attempt.payTo, value: attempt.atomicAmount, validAfter: "0", validBefore: String(Math.floor(Date.parse(attempt.expiresAt) / 1000)), nonce: attempt.nonce };
      const typedData = {
        types: {
          EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
          TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }],
        }, primaryType: "TransferWithAuthorization", domain: { name: "USDC", version: "2", chainId: 84532, verifyingContract: ASSET }, message: authorization,
      };
      const signature = await provider.request({ method: "eth_signTypedData_v4", params: [from, JSON.stringify(typedData)] });
      if (!current(run)) return;
      if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) throw new Error("The wallet did not return a supported signature. No payment was submitted.");
      if (Date.parse(attempt.expiresAt) <= Date.now()) { setNow(Date.now()); throw new Error("This payment review expired while your wallet was open. No payment proof was submitted. Check the original order."); }
      signed = true; signedInView.current = true;
      if (!marker(true)) throw new Error("Safe payment recovery could not be retained in this browser. No payment proof was sent.");
      setUncertain(true); setNotice("Checking the signed test payment. Do not approve another payment while its outcome is being checked.");
      const payload = { x402Version: 2, resource: attempt.required.resource, accepted: attempt.requirements, payload: { signature, authorization } };
      const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload))));
      const controller = new AbortController(); request.current = controller;
      const response = await apiFetch("/api/checkout/x402", { method: "POST", body: JSON.stringify({ bookingId }), headers: { "PAYMENT-SIGNATURE": encoded }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]) });
      if (!current(run)) return;
      if (response.status === 401 || response.status === 403) { setSnapshot(null); throw new Error("Your access could not be verified after approval. Sign in and read the original payment status before doing anything else."); }
      const data: unknown = await response.json();
      if (!current(run)) return;
      if (!response.ok) throw new Error("The signed payment outcome was not confirmed. Read the original payment status; do not approve or submit it again.");
      accept(data); setNotice("");
    } catch (failure) {
      if (current(run)) {
        setNotice("");
        const rejected = object(failure) && failure.code === 4001;
        setError(signed ? "The signed payment outcome is unverified. Check its saved status before any further payment. No automatic retry was sent." : rejected ? "Wallet approval was cancelled. No signed payment was submitted." : failure instanceof Error ? failure.message : "Wallet approval could not be completed. No payment was submitted.");
        if (signed) setUncertain(true);
      }
    } finally { if (current(run)) { working.current = false; setBusy(false); } }
  }

  const attempt = snapshot?.attempt;
  const expired = attempt ? Date.parse(attempt.expiresAt) <= now : false;
  const pending = Boolean(attempt && ["VERIFYING", "SETTLING", "UNKNOWN", "SETTLED"].includes(attempt.status));
  return <section className="card-surface mx-auto w-full max-w-2xl min-w-0 space-y-6 p-5 sm:p-8" aria-label="Test crypto payment">
    <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck aria-hidden size={18} /> Base Sepolia · test payment</div>
    <div className="space-y-2"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Review your test payment</h1><p className="text-sm text-muted">This checkout uses test USDC. It cannot take mainnet funds or confirm a live paid order.</p></div>
    {!bookingId ? <p role="alert">Open a specific order to review its payment.</p> : !userId ? <div className="space-y-3"><p>Sign in to view this order’s payment.</p><Link href={x402LoginRedirectForOrder(bookingId,"testnet")} className={buttonClassName()}>Sign in</Link></div> : <>
      {loading && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 aria-hidden size={17} className="animate-spin" /> Reading saved payment…</p>}
      {snapshot && <dl className="space-y-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Amount due</dt><dd className="font-semibold">{money(snapshot.amountCents)}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Accounting currency</dt><dd>South African rand</dd></div></dl>}
      {snapshot && !snapshot.available && <p role="status" className="rounded-2xl border border-foreground/15 p-4 text-sm">{snapshot.reason || "Test crypto checkout is not configured for this environment. Existing payment options remain separate."}</p>}
      {attempt && <div className="min-w-0 space-y-4 rounded-2xl border border-foreground/15 p-4">
        <h2 className="font-semibold">Saved payment review</h2>
        <dl className="space-y-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Exact test amount</dt><dd className="break-all font-semibold">{tokenAmount(attempt.atomicAmount)} test USDC</dd></div><div><dt className="text-muted">Recipient on Base Sepolia</dt><dd className="mt-1 break-all font-mono text-xs">{attempt.payTo}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted">Review expires</dt><dd>{new Date(attempt.expiresAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST</dd></div></dl>
        <p className="text-xs text-muted">Review the recipient, test network and exact amount in your wallet. Signing authorizes this transfer. A signature alone is not a confirmed payment.</p>
        <p className="text-xs text-muted">Test conversion: {attempt.rate.source} · recorded {new Date(attempt.rate.observedAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST. This is not a live exchange-rate guarantee.</p>
        {attempt.transaction && <div className="text-sm"><p className="text-muted">Recorded transaction reference</p><p className="mt-1 break-all font-mono text-xs">{attempt.transaction}</p></div>}
      </div>}
      {attempt?.status === "PAID" && <p role="status" className="flex items-start gap-2 text-sm font-semibold"><CheckCircle2 aria-hidden size={19} className="shrink-0" /> Test payment confirmed and recorded. This is not live settlement.</p>}
      {pending && <p role="status" className="flex items-start gap-2 text-sm"><Clock aria-hidden size={19} className="shrink-0" /> {attempt?.status === "SETTLED" ? "The test transfer was received; the order’s payment record still needs confirmation." : "The original payment is being checked. Do not approve another payment."}</p>}
      {attempt?.status === "REJECTED" && <p role="status" className="text-sm">This test payment was rejected. Check the original order or contact support before another payment.</p>}
      {attempt?.status === "PREPARED" && expired && <p role="status" className="text-sm">This payment review has expired. Read the saved order status; expired terms cannot be signed here.</p>}
      {uncertain && !pending && attempt?.status !== "PAID" && <p className="text-sm">A previous action has an unverified outcome. Only status checks are available; no new wallet approval will be requested.</p>}
      {snapshot?.available && !walletPresent && !loading && !pending && attempt?.status !== "PAID" && <p className="text-sm">No compatible wallet was detected in this browser. Open this same order in your trusted wallet’s browser to continue; never share a seed phrase or private key.</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <p role="alert" className="break-words text-sm text-danger">{error}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {snapshot?.available && !attempt && !uncertain && <Button className="w-full sm:w-auto" disabled={busy || loading} onClick={() => void prepare()}>{busy ? <Loader2 aria-hidden size={17} className="animate-spin" /> : <Wallet aria-hidden size={17} />}Review test payment</Button>}
        {snapshot?.available && attempt?.status === "PREPARED" && !uncertain && !expired && <Button className="h-auto min-h-12 w-full whitespace-normal py-3 sm:w-auto" disabled={busy || !walletPresent} onClick={() => void approve()}>{busy ? <Loader2 aria-hidden size={17} className="animate-spin" /> : <Wallet aria-hidden size={17} />}Approve test payment in wallet</Button>}
        <Button variant="outline" className="w-full sm:w-auto" disabled={busy} onClick={() => void load()}><RefreshCw aria-hidden size={17} />Check saved payment status</Button>
      </div>
    </>}
    <div className="flex flex-wrap gap-4 border-t border-foreground/12 pt-4 text-sm"><Link className="underline underline-offset-4" href={bookingId ? `/track/${encodeURIComponent(bookingId)}` : "/orders"}>Back to order</Link><Link className="underline underline-offset-4" href="/support">Payment support</Link></div>
  </section>;
}
