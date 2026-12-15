"use client";

import Link from "next/link";
import { useState } from "react";
import { apiFetch } from "@/lib/store";
import { formatZar } from "@/lib/utils";

type Quote = {
  reviewId: string; name: string; expiresAt: string; dropoff: { address: string };
  unitCents: number; deliveryCents: number; totalCents: number;
};

export default function Review() {
  const [quote, setQuote] = useState<Quote>();
  const [order, setOrder] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const response = await apiFetch("/api/pilot/freshstop", {
        method: "POST",
        body: JSON.stringify(quote ? { reviewId: quote.reviewId, confirmed: true } : { action: "review" }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) setQuote(undefined);
        setMessage(data.error || "Check Your orders before trying again.");
      } else if (quote) {
        setOrder(data.bookingId);
      } else {
        setQuote(data);
      }
    } catch {
      setMessage(quote ? "Check Your orders or retry this same confirmation." : "Could not load the pack. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="container-app max-w-lg space-y-5 py-12">
    <span className="eyebrow">Local rehearsal · No charge</span>
    <h1 className="text-3xl font-bold">FreshStop Umkomaas</h1>
    {quote && <section className="space-y-2">
      <p>1 × {quote.name} · {formatZar(quote.unitCents / 100)}</p>
      <p>Delivery to {quote.dropoff.address} · {formatZar(quote.deliveryCents / 100)}</p>
      <strong>Total {formatZar(quote.totalCents / 100)}</strong>
      {!order && <p>Confirm by {new Date(quote.expiresAt).toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg" })} SAST.</p>}
    </section>}
    {order ? <p role="status">Order …{order.slice(-6)} created. Demo checkout pending.</p> :
      <button className="action-primary" disabled={busy} onClick={submit}>
        {busy ? "Please wait…" : quote ? "Confirm test delivery" : "Review one pack"}
      </button>}
    {message && <p role="alert">{message}</p>}
    <Link className="block underline" href="/orders">Your orders</Link>
  </main>;
}
