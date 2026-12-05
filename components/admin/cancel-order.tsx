"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/store";

/**
 * An operator ending an order: cancel, and refund it if it was paid.
 *
 * The only way out for an order stuck after pickup (a General gone quiet, a
 * customer who cannot give the code), which used to sit paid forever with the
 * General kept BUSY. It goes through the same cancel route as a customer's
 * cancel, so the refund, the ledger reversal, the chat and every notice are the
 * same code; the operator's reason is kept on the order's audit trail.
 */
export function CancelOrder({ bookingId, paid, onDone }: { bookingId: string; paid: boolean; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const id = useId();

  async function submit() {
    setBusy(true);
    setResult(null);
    try {
      const res = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "The order could not be cancelled.");
      setResult({
        ok: true,
        text: typeof data.message === "string"
          ? data.message
          : paid ? "Cancelled. The refund has been requested." : "Cancelled.",
      });
      setOpen(false);
      // Long enough to read the outcome before the list refreshes and the
      // order leaves it.
      if (onDone) setTimeout(onDone, 4000);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "The order could not be cancelled." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      {open ? (
        <div className="space-y-2 rounded-xl border border-danger/30 p-3">
          <label htmlFor={id} className="block text-sm font-medium">
            Why is this order being cancelled{paid ? " and refunded" : ""}?
          </label>
          <textarea
            id={id}
            className="input-field min-h-[64px] w-full text-sm"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For the audit trail, e.g. General unreachable for an hour"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="default" className="bg-danger text-white" disabled={busy || reason.trim().length < 3} onClick={() => void submit()}>
              {busy ? "Cancelling…" : paid ? "Cancel and refund" : "Cancel order"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" size="sm" variant="outline" className="text-danger" onClick={() => { setOpen(true); setResult(null); }}>
          {paid ? "Cancel & refund…" : "Cancel order…"}
        </Button>
      )}
      {result && (
        <p role={result.ok ? "status" : "alert"} className={`mt-2 text-sm ${result.ok ? "text-primary" : "text-danger"}`}>
          {result.text}
        </p>
      )}
    </div>
  );
}
