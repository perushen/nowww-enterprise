"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { LiveMap } from "@/components/map/live-map";

function SuccessInner() {
  const params = useSearchParams();
  const sessionId = params.get("session_id");
  const bookingIdParam = params.get("booking_id");
  const demo = params.get("demo") === "1";
  const [bookingId, setBookingId] = useState(bookingIdParam);
  const [status, setStatus] = useState<"loading" | "ok" | "error">(
    sessionId || bookingIdParam ? "loading" : "ok",
  );

  useEffect(() => {
    async function confirm() {
      if (demo && bookingIdParam) {
        setBookingId(bookingIdParam);
        setStatus("ok");
        return;
      }
      if (!sessionId) {
        setStatus("ok");
        return;
      }
      try {
        const res = await fetch(`/api/checkout/confirm?session_id=${sessionId}`);
        const data = await res.json();
        if (data.bookingId) setBookingId(data.bookingId);
        setStatus(res.ok ? "ok" : "error");
      } catch {
        setStatus("error");
      }
    }
    void confirm();
  }, [sessionId, bookingIdParam, demo]);

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="card-surface space-y-5 p-8 text-center">
        {status === "loading" ? (
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-primary" />
        ) : (
          <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
        )}
        <h1 className="text-2xl font-bold">
          {demo ? "Payment recorded (demo)" : "Payment successful"}
        </h1>
        <p className="text-sm text-gray-400">
          {bookingId
            ? `Booking ${bookingId.slice(0, 14)}… is confirmed.`
            : "Your nowww order is paid."}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/orders">
            <Button>View orders</Button>
          </Link>
          <Link href="/ride">
            <Button variant="outline">Track ride</Button>
          </Link>
        </div>
      </div>

      <div className="mt-6">
        <p className="mb-3 text-sm text-gray-400">Live tracking</p>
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
