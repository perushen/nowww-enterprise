"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/store";
import { Button } from "@/components/ui/button";

type Challenge = {
  wallet: string;
  message: string;
  issuedAt: string;
  expiresAt: string;
  network: string;
  notice: string;
};
type Provider = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };
const addr = /^0x[0-9a-fA-F]{40}$/;
const sig = /^0x[0-9a-fA-F]{130}$/;

/** Admin proof-of-control only. This component never submits a token transfer. */
export default function TreasuryWalletProof() {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signature, setSignature] = useState("");
  const [proof, setProof] = useState("");
  useEffect(() => {
    let alive = true;
    void apiFetch("/api/admin/x402-mainnet/wallet-challenge", { cache: "no-store" })
      .then(async r => { const json = await r.json(); if (!r.ok) throw Error(json.error || "Challenge unavailable."); return json; })
      .then(data => { if (alive) setChallenge(data as Challenge); })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : "No valid wallet challenge."); });
    return () => { alive = false; };
  }, []);

  async function signAndVerify() {
    if (!challenge || busy) return;
    const ethereum = (window as Window & { ethereum?: Provider }).ethereum;
    if (!ethereum?.request) {
      setError("No injected wallet was found. Uniswap Wallet connects to websites using WalletConnect v2, which is not yet installed in this NOWWW preview. Do not import your seed phrase into a browser or approve any transfer.");
      return;
    }
    setBusy(true); setError(""); setProof(""); setSignature("");
    try {
      if (Date.parse(challenge.expiresAt) <= Date.now()) throw Error("This challenge expired. A new one must be issued.");
      const network = await ethereum.request({ method: "eth_chainId" });
      if (network !== "0x2105") throw Error("Choose Base Mainnet (8453) in the wallet before signing the message.");
      const accounts = await ethereum.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || !accounts.some(a => typeof a === "string" && addr.test(a) && a.toLowerCase() === challenge.wallet.toLowerCase()))
        throw Error("The connected wallet does not match NOWWW's proposed receiving address.");
      const wallet = accounts.find(a => typeof a === "string" && a.toLowerCase() === challenge.wallet.toLowerCase()) as string;
      const signed = await ethereum.request({ method: "personal_sign", params: [challenge.message, wallet] });
      if (typeof signed !== "string" || !sig.test(signed)) throw Error("Wallet did not provide a valid message signature.");
      const response = await apiFetch("/api/admin/x402-mainnet/wallet-challenge", {
        method: "POST", body: JSON.stringify({ signature: signed }),
      });
      const data: { verified?: boolean; error?: string } = await response.json();
      if (!response.ok || data.verified !== true) throw Error(data.error || "Wallet ownership signature was rejected.");
      setSignature(signed);
      setProof("Wallet key control verified. Save this signature for the separate business treasury review. No funds have moved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet signature verification could not be completed.");
    } finally { setBusy(false); }
  }

  return <section className="card-surface space-y-3 p-4 sm:p-5" aria-label="NOWWW treasury wallet ownership">
    <h2 className="text-lg font-semibold">Verify business receiving wallet</h2>
    <p className="text-sm text-muted">Sign a plain-text, no-transfer message to prove control. This does not authorize USDC payments, spending, or merchant payouts.</p>
    {challenge ? <>
      <p className="break-all font-mono text-xs">{challenge.wallet}</p>
      <p className="text-xs text-muted">Base Mainnet · Expires {new Date(challenge.expiresAt).toLocaleString("en-ZA")}</p>
      <label htmlFor="wallet-ownership-message" className="text-sm font-semibold">Message to sign (read before approving)</label>
      <textarea id="wallet-ownership-message" readOnly rows={8} value={challenge.message}
        className="w-full rounded-xl border border-foreground/20 bg-transparent p-3 font-mono text-xs" />
      <Button type="button" disabled={busy} onClick={() => void signAndVerify()}>
        {busy ? "Verifying signature…" : "Sign ownership message with connected wallet"}
      </Button>
      <p className="text-xs text-muted">Uniswap Wallet uses WalletConnect v2. This screen currently supports injected wallets only; mobile Uniswap connection must be implemented and tested before signing. Never enter a recovery phrase or private key.</p>
    </> : <p className="text-xs text-muted">Checking the business wallet challenge…</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {proof && <p role="status" className="text-sm font-semibold">{proof}</p>}
    {signature && <div className="space-y-2">
      <label htmlFor="ownership-signature" className="text-sm font-semibold">Verified, expiring ownership signature (copy for authorized configuration)</label>
      <textarea id="ownership-signature" readOnly rows={3} value={signature}
        className="w-full rounded-xl border border-foreground/20 bg-transparent p-3 font-mono text-xs" />
      <Button variant="outline" type="button" onClick={() => void navigator.clipboard?.writeText(signature)}>Copy signature</Button>
    </div>}
  </section>;
}
