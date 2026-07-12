"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AppShell } from "@/components/site/app-shell";

function OzowRedirectInner() {
  const params = useSearchParams();
  const bookingId = params.get("bookingId");
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string> | null>(null);
  const [action, setAction] = useState("https://pay.ozow.com");

  useEffect(() => {
    if (!bookingId) {
      setError("Missing bookingId");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingId, provider: "ozow" }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Ozow checkout failed");
        if (data.mode !== "ozow" || !data.form?.fields) {
          throw new Error("Unexpected checkout response");
        }
        if (cancelled) return;
        setAction(data.form.action || "https://pay.ozow.com");
        setFields(data.form.fields);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  useEffect(() => {
    if (fields && formRef.current) {
      formRef.current.submit();
    }
  }, [fields]);

  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      {error ? (
        <p className="text-red-400">{error}</p>
      ) : (
        <>
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
          <p className="mt-4 text-gray-300">Redirecting to Ozow Instant EFT…</p>
          <p className="mt-2 text-xs text-gray-500">
            Pay securely from your South African bank.
          </p>
        </>
      )}

      {fields && (
        <form ref={formRef} action={action} method="POST" className="hidden">
          {Object.entries(fields).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        </form>
      )}
    </div>
  );
}

export default function OzowCheckoutPage() {
  return (
    <AppShell showNav={false}>
      <Suspense
        fallback={
          <div className="flex justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        }
      >
        <OzowRedirectInner />
      </Suspense>
    </AppShell>
  );
}
