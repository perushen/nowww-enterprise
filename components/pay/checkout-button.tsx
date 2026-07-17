"use client";

import { useEffect, useState } from "react";
import { Loader2, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";

type Provider = "stripe" | "demo";

export function CheckoutButton({
  bookingId,
  className = "",
  defaultProvider,
}: {
  bookingId: string;
  className?: string;
  /** Force a provider; otherwise auto from available */
  defaultProvider?: Provider | "auto";
}) {
  const [available, setAvailable] = useState<Provider[]>(["demo"]);
  const [provider, setProvider] = useState<Provider>("demo");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/checkout")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list = (data.available || ["demo"]) as Provider[];
        setAvailable(list);
        if (
          defaultProvider &&
          defaultProvider !== "auto" &&
          list.includes(defaultProvider)
        ) {
          setProvider(defaultProvider);
        } else if (list.includes("stripe")) {
          setProvider("stripe");
        } else {
          setProvider("demo");
        }
      })
      .catch(() => {
        if (!cancelled) setAvailable(["demo"]);
      });
    return () => {
      cancelled = true;
    };
  }, [defaultProvider]);

  async function pay() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, provider }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Checkout failed");

      if (data.url) {
        window.location.href = data.url;
        return;
      }

      throw new Error("No checkout URL returned");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Payment failed");
      setLoading(false);
    }
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {available.includes("demo") && !available.includes("stripe") && (
        <p className="text-center text-xs text-gray-500">
          Demo pay (add Stripe keys for live card payments)
        </p>
      )}

      <Button
        type="button"
        size="lg"
        className="w-full"
        onClick={pay}
        disabled={loading}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <CreditCard className="h-4 w-4" />
        )}
        {provider === "stripe" ? "Pay with card" : "Pay now (demo)"}
      </Button>
      {error && (
        <p className="text-center text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
