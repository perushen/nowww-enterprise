"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Banknote, FileText, Loader2, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

/**
 * Paying merchants and Generals.
 *
 * The screen deliberately shows four numbers per party rather than one. "Owed"
 * is what the ledger allocated to them, "in progress" is money for orders not
 * yet delivered, "moving" is a transfer handed to the bank whose outcome is
 * unknown, and "ready" is the only one an operator may act on. Collapsing those
 * into a single figure is how somebody pays for an order that has not arrived,
 * or pays the same money twice because they refreshed.
 *
 * The server refuses anything above "ready" regardless of what is rendered here.
 * This screen is a convenience, never the authority.
 */

type Balance = {
  owedCents: number;
  unsettledCents: number;
  inFlightCents: number;
  readyCents: number;
  paidCents: number;
  currency: string;
  reviewAllocationCents?:number;reviewBookingCount?:number;sandboxAllocationCents?:number;requiresReconciliation:boolean;
};

type Account = {
  id: string;
  bankName: string;
  last4: string;
  accountName: string;
  currency: string;
} | null;

type Party = {
  actor: "MERCHANT" | "DRIVER";
  id: string;
  name: string;
  contact: string | null;
  balance: Balance;
  account: Account;
  /** When their bank confirmation letter arrived, or null if none has. */
  bankLetterAt: string | null;
};

/** A transfer the provider is holding for a one-time pin. */
type AwaitingPin = { reference: string; amountCents: number } | null;

type Payout = {
  id: string;
  recipient: string;
  amountCents: number;
  currency: string;
  reference: string;
  status: "PENDING" | "RECORDED" | "REVERSED";
  rail: string;
  paidAt: string;
  note: string | null;
  recordedById: string;
};

type Configuration = { ready: boolean; mode: string; missing: string[]; hint: string | null };

type Bank = { name: string; code: string };

function rands(cents: number) {
  return `R${(cents / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const STATUS_TONE: Record<string, string> = {
  PENDING: "text-warning",
  RECORDED: "text-primary",
  REVERSED: "text-danger",
};

export default function AdminPayoutsPage() {
  const [parties, setParties] = useState<Party[]>([]);
  const [recent, setRecent] = useState<Payout[]>([]);
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [transfersAvailable, setTransfersAvailable] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/admin/payouts", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "The payout queue could not be loaded");
    setParties(body.parties ?? []);
    setRecent(body.recent ?? []);
    setConfiguration(body.transferConfiguration ?? null);
    setTransfersAvailable(Boolean(body.transfersAvailable));
    setNotice(typeof body.notice === "string" ? body.notice : null);
    return Boolean(body.transfersAvailable);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const available = await load();
        // The bank list only exists when the provider is reachable, and a picker
        // is the point: a typed bank code is a wrong bank code.
        if (available && !cancelled) {
          const res = await apiFetch("/api/admin/payouts/banks", { cache: "no-store" });
          const body = await res.json();
          if (!cancelled && res.ok) setBanks(body.banks ?? []);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "The payout queue could not be loaded");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The payout queue could not be loaded");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payouts</h1>
          <p className="mt-1 text-muted">
            What the platform owes, and paying it. Nothing here is a ledger entry: the books stay balanced and a
            payout is recorded against them.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()}>
          <RefreshCw className="h-4 w-4" />
          Refresh
        </Button>
      </div>

      {configuration && !configuration.ready && (
        <div className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm" role="alert">
          <p className="font-semibold text-warning">Transfers are off. You can still record an EFT you made.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            {configuration.missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {configuration.hint && <p className="mt-2 text-muted">{configuration.hint}</p>}
        </div>
      )}

      {configuration?.ready && configuration.mode === "test" && (
        <p className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-3 text-sm text-muted">
          The payment provider is in <strong className="text-foreground">test mode</strong>. Transfers here move no
          real money.
        </p>
      )}

      {notice && <p className="text-xs text-muted">{notice}</p>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : parties.length === 0 ? (
        <div className="card-surface p-8 text-center text-muted">
          Nobody is owed anything yet. A merchant becomes payable when an order is delivered.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {parties.map((party) => (
            <PartyCard
              key={`${party.actor}:${party.id}`}
              party={party}
              banks={banks}
              transfersAvailable={transfersAvailable}
              busy={busy}
              setBusy={setBusy}
              open={open === `${party.actor}:${party.id}`}
              toggle={() => setOpen(open === `${party.actor}:${party.id}` ? null : `${party.actor}:${party.id}`)}
              onDone={() => void refresh()}
            />
          ))}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Recent payouts</h2>
        {recent.length === 0 ? (
          <div className="card-surface p-6 text-center text-muted">Nothing has been paid yet.</div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-foreground/[0.03] text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Rail</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2">By</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((row) => (
                  <tr key={row.id} className="border-t border-foreground/10">
                    <td className="px-3 py-2 text-muted">{new Date(row.paidAt).toLocaleDateString("en-ZA")}</td>
                    <td className="px-3 py-2 font-medium">{rands(row.amountCents)}</td>
                    <td className={`px-3 py-2 font-medium ${STATUS_TONE[row.status] ?? ""}`}>
                      {row.status.toLowerCase()}
                    </td>
                    <td className="px-3 py-2 text-muted">{row.rail === "MANUAL" ? "EFT" : "Transfer"}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted">{row.reference}</td>
                    <td className="px-3 py-2 text-muted">{row.recordedById}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function PartyCard({
  party, banks, transfersAvailable, busy, setBusy, open, toggle, onDone,
}: {
  party: Party;
  banks: Bank[];
  transfersAvailable: boolean;
  busy: string | null;
  setBusy: (v: string | null) => void;
  open: boolean;
  toggle: () => void;
  onDone: () => void;
}) {
  const key = `${party.actor}:${party.id}`;
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [awaitingPin, setAwaitingPin] = useState<AwaitingPin>(null);
  const [pin, setPin] = useState("");

  // Bank details, read off the applicant's uploaded letter. Held only long
  // enough to post: never put in component state that outlives the request.
  const [accountNumber, setAccountNumber] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [holder, setHolder] = useState("");

  /**
   * Open the bank letter here rather than sending the operator to Approvals.
   *
   * Asks for that one kind, so paying somebody does not sign links to their ID
   * and licence as a side effect. The link is minted now and dies in two
   * minutes, which is why it is fetched on the press rather than with the page.
   */
  async function openLetter() {
    setBusy(key + "letter");
    setProblem(null);
    try {
      const res = await apiFetch(
        `/api/admin/approvals/documents?actor=${party.actor}&id=${encodeURIComponent(party.id)}&kind=bank`,
        { cache: "no-store" },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "The bank letter could not be opened");
      const letter = (body.documents ?? []).find((d: { url: string | null }) => d.url);
      if (!letter) {
        throw new Error(
          body.remedy || "No link came back for that letter. Check this operator can open documents.",
        );
      }
      window.open(letter.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The bank letter could not be opened");
    } finally {
      setBusy(null);
    }
  }

  const { balance } = party;
  const cents = Math.round(Number(amount.replace(/[^\d.]/g, "")) * 100);
  const payable = balance.requiresReconciliation===false&&Number.isFinite(cents) && cents > 0 && cents <= balance.readyCents;

  async function pay(rail: "MANUAL" | "TRANSFER") {
    setBusy(key + rail);
    setProblem(null);
    setResult(null);
    try {
      const res = await apiFetch("/api/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: party.actor, id: party.id, amountCents: cents, rail,
          ...(rail === "MANUAL" ? { reference: reference.trim() } : {}),
          note: note.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "The payout was not made");
      if (body.needsProviderOtp) {
        // Not a failure and not a payment in progress: it will not move until a
        // pin is entered. Keeping Transfers OTP on is a deliberate defence, so
        // the pin is asked for here rather than sending an operator to somebody
        // else's dashboard.
        setAwaitingPin({ reference: body.payout.reference, amountCents: body.payout.amountCents });
        setResult("A one-time pin has been sent. Enter it below to release this payment.");
      } else {
        setResult(
          rail === "TRANSFER"
            ? "Sent. It stays as moving until the provider confirms it."
            : "Recorded.",
        );
      }
      setAmount("");
      setReference("");
      setNote("");
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The payout was not made");
    } finally {
      setBusy(null);
    }
  }

  /**
   * Release a transfer the provider is holding.
   *
   * The pin is posted and never kept: it is the second factor, and a second
   * factor sitting in a browser tab next to a signed-in admin session is not
   * one. Cleared on every outcome, including a refusal.
   */
  async function releaseWithPin(resend = false) {
    if (!awaitingPin) return;
    setBusy(key + "pin");
    setProblem(null);
    try {
      const res = await apiFetch("/api/admin/payouts/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference: awaitingPin.reference, ...(resend ? { resend: true } : { otp: pin.trim() }) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "That pin was not accepted");
      if (resend) {
        setResult("A new pin has been sent.");
        return;
      }
      setAwaitingPin(null);
      setResult(body.status === "RECORDED" ? "Released. The provider has taken it." : "The provider refused it.");
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That pin was not accepted");
    } finally {
      setPin("");
      setBusy(null);
    }
  }

  async function addAccount() {
    setBusy(key + "account");
    setProblem(null);
    setResult(null);
    try {
      const res = await apiFetch("/api/admin/payouts/recipients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: party.actor, id: party.id,
          accountNumber: accountNumber.trim(), bankCode, name: holder.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Those bank details were not accepted");
      // Cleared immediately. There is no reason for an account number to sit in
      // a browser tab after the provider has taken it.
      setAccountNumber("");
      setHolder("");
      setBankCode("");
      setResult(body.confirm || "Bank account saved.");
      onDone();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Those bank details were not accepted");
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="rounded-2xl border border-foreground/10 bg-foreground/[0.03] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{party.name}</h3>
          <p className="text-xs uppercase tracking-wide text-muted">
            {party.actor === "MERCHANT" ? "Merchant" : "Admiral"}
          </p>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-xl font-semibold">{rands(balance.readyCents)}</span>
          <span className="block text-[11px] uppercase tracking-wide text-muted">ready</span>
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <dt className="text-muted">Owed in total</dt>
        <dd className="text-right">{rands(balance.owedCents)}</dd>
        <dt className="text-muted">Orders in progress</dt>
        <dd className="text-right">{rands(balance.unsettledCents)}</dd>
        <dt className="text-muted">Moving now</dt>
        <dd className={`text-right ${balance.inFlightCents > 0 ? "text-warning" : ""}`}>
          {rands(balance.inFlightCents)}
        </dd>
        <dt className="text-muted">Paid to date</dt>
        <dd className="text-right">{rands(balance.paidCents)}</dd>
      </dl>

      {balance.requiresReconciliation&&<div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-sm"><p className="font-semibold text-warning">Payout held for reconciliation</p><p>{balance.reviewBookingCount??0} recorded booking(s) need payment evidence. Observed unresolved allocation: {rands(balance.reviewAllocationCents??0)}. This is not cleared money.</p><Link className="underline" href="/admin/payment-provenance">Review payment provenance</Link></div>}
      {!!balance.sandboxAllocationCents&&<p className="mt-2 text-xs text-muted">Observed test allocation {rands(balance.sandboxAllocationCents)}; excluded from payable funds.</p>}
      {balance.inFlightCents > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          A payment is with the bank. Nothing more can be sent until it clears.
        </p>
      )}

      <p className="mt-3 text-xs text-muted">
        {party.account ? (
          <>
            {party.account.bankName} ····{party.account.last4} · {party.account.accountName}
          </>
        ) : (
          <span className="text-warning">No bank account on file.</span>
        )}
      </p>

      <Button variant="outline" size="sm" className="mt-3" onClick={toggle}>
        <Banknote className="h-4 w-4" />
        {open ? "Close" : "Pay"}
      </Button>

      {open && (
        <div className="mt-3 space-y-3 border-t border-foreground/10 pt-3">
          {!party.account && transfersAvailable && (
            <div className="space-y-2 rounded-xl border border-foreground/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide">Bank details, from their letter</p>
              <p className="text-[11px] text-muted">
                Read these off the applicant&apos;s bank confirmation letter. Only the provider&apos;s code and the
                last four digits are stored — the number itself is never kept here.
              </p>
              {party.bankLetterAt ? (
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void openLetter()}>
                  {busy === key + "letter" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                  Open bank letter
                </Button>
              ) : (
                <p className="text-[11px] text-warning">
                  They have not uploaded a bank confirmation letter yet. Ask for one before entering an account.
                </p>
              )}
              <input
                value={holder}
                onChange={(e) => setHolder(e.target.value)}
                placeholder="Account holder, as the letter shows it"
                className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
              />
              <select
                value={bankCode}
                onChange={(e) => setBankCode(e.target.value)}
                className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
              >
                <option value="">Choose the bank</option>
                {banks.map((bank) => (
                  <option key={bank.code} value={bank.code}>{bank.name}</option>
                ))}
              </select>
              <input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Account number"
                className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
              />
              <Button
                size="sm"
                disabled={busy !== null || !accountNumber.trim() || !bankCode || !holder.trim()}
                onClick={() => void addAccount()}
              >
                {busy === key + "account" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save account
              </Button>
            </div>
          )}

          <label className="block text-xs text-muted">
            Amount in rands
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              placeholder={(balance.readyCents / 100).toFixed(2)}
              className="mt-1 w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm text-foreground outline-none focus:border-primary/40"
            />
          </label>
          {amount && !payable && (
            <p className="text-xs text-danger">
              Enter an amount between R0,01 and {rands(balance.readyCents)}.
            </p>
          )}

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
          />

          <div className="flex flex-wrap gap-2">
            {transfersAvailable && (
              <Button
                size="sm"
                disabled={busy !== null || !payable || !party.account || balance.inFlightCents > 0}
                onClick={() => void pay("TRANSFER")}
              >
                {busy === key + "TRANSFER" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send transfer
              </Button>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-foreground/10 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide">Or record an EFT you already made</p>
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Bank reference"
              className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm outline-none focus:border-primary/40"
            />
            <p className="text-[11px] text-muted">
              Nothing here can confirm a manual EFT. This records that you say it went out, and that it was you.
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null || !payable || !reference.trim()}
              onClick={() => void pay("MANUAL")}
            >
              {busy === key + "MANUAL" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Record payment
            </Button>
          </div>

          {awaitingPin && (
            <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
              <p className="text-xs font-semibold text-warning">
                Waiting for a one-time pin · {rands(awaitingPin.amountCents)}
              </p>
              <p className="text-[11px] text-muted">
                Your payment provider sent a pin to the account owner. This payment does not move until it is
                entered. It is not stored anywhere.
              </p>
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                placeholder="One-time pin"
                className="w-full rounded-lg border border-foreground/10 bg-background/40 px-3 py-2 text-sm tracking-widest outline-none focus:border-primary/40"
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy !== null || pin.trim().length < 4} onClick={() => void releaseWithPin()}>
                  {busy === key + "pin" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Release payment
                </Button>
                <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void releaseWithPin(true)}>
                  Send a new pin
                </Button>
              </div>
            </div>
          )}

          {problem && <p className="text-xs text-danger" role="alert">{problem}</p>}
          {result && <p className="text-xs text-primary">{result}</p>}
        </div>
      )}
    </article>
  );
}
