"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MapPin, Radio } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { LiveMap } from "@/components/map/live-map";

function SuccessInner() {
  const params = useSearchParams();
  const sessionId = params.get("session_id");
  const bookingIdParam = params.get("booking_id");
  const demo = params.get("demo") === "1";
  const provider = params.get("provider");
  const ozowRef = params.get("ref");
  const [bookingId, setBookingId] = useState(bookingIdParam);
  const [status, setStatus] = useState<"loading" | "ok" | "error" | "pending">(
    "loading",
  );
  const [message, setMessage] = useState("Confirming payment…");

  useEffect(() => {
    async function confirm() {
      if (demo && bookingIdParam) {
        setBookingId(bookingIdParam);
        setStatus("ok");
        setMessage("Demo payment recorded — Generals and stores were notified");
        return;
      }

      // Ozow browser return — notify webhook is source of truth
      if (provider === "ozow" || ozowRef) {
        try {
          const res = await fetch(
            `/api/checkout/ozow/confirm?ref=${encodeURIComponent(ozowRef || "")}`,
          );
          const data = await res.json();
          if (data.bookingId) setBookingId(data.bookingId);
          if (data.paymentStatus === "PAID") {
            setStatus("ok");
            setMessage(
              "Ozow Instant EFT confirmed — live alerts sent across the network",
            );
          } else {
            setStatus("pending");
            setMessage(
              "Payment submitted. Status updates when Ozow notifies our server (usually a few seconds).",
            );
          }
        } catch {
          setStatus("pending");
          setMessage("Payment submitted. Check Orders for final status.");
        }
        return;
      }

      if (!sessionId) {
        setStatus("ok");
        setMessage("Payment successful — tracking is live");
        return;
      }

      try {
        const res = await fetch(
          `/api/checkout/confirm?session_id=${sessionId}`,
        );
        const data = await res.json();
        if (data.bookingId) setBookingId(data.bookingId);
        setStatus(res.ok ? "ok" : "error");
        setMessage(
          res.ok
            ? "Card payment confirmed — customer, store and General alerts are live"
            : "Could not confirm",
        );
      } catch {
        setStatus("error");
        setMessage("Could not confirm payment");
      }
    }
    void confirm();
  }, [sessionId, bookingIdParam, demo, provider, ozowRef]);

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="card-surface space-y-5 p-8 text-center">
        {status === "loading" ? (
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-primary" />
        ) : status === "error" ? (
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 text-red-400">
            !
          </div>
        ) : (
          <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
        )}
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary">
            <Radio className="h-3 w-3" />
            Live network
          </span>
        </div>
        <h1 className="text-2xl font-bold">
          {status === "pending"
            ? "Payment processing"
            : status === "error"
              ? "Confirmation issue"
              : "Payment successful"}
        </h1>
        <p className="text-sm text-zinc-400">{message}</p>
        {bookingId && (
          <p className="text-sm text-zinc-500">
            Booking{" "}
            <code className="font-mono text-primary">
              {bookingId.slice(0, 14)}…
            </code>
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3">
          {bookingId && (
            <Link href={`/track/${bookingId}`}>
              <Button>
                <MapPin className="h-4 w-4" />
                Track live
              </Button>
            </Link>
          )}
          <Link href="/orders">
            <Button variant={bookingId ? "outline" : "default"}>
              View orders
            </Button>
          </Link>
          <Link href="/customer">
            <Button variant="ghost">Customer hub</Button>
          </Link>
        </div>
      </div>

      <div className="mt-6">
        <p className="mb-3 text-sm font-medium text-zinc-500">Live tracking</p>
        <LiveMap bookingId={bookingId} height={280} />
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        }
      >
        <SuccessInner />
      </Suspense>
    </AppShell>
  );
}
