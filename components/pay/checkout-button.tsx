"use client";

import { useEffect, useState } from "react";
import { Loader2, CreditCard, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Provider = "stripe" | "ozow" | "demo";

export function CheckoutButton({
  bookingId,
  className = "",
  defaultProvider,
}: {
  bookingId: string;
  className?: string;
  /** Force a provider; otherwise user can pick from available */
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
        if (defaultProvider && defaultProvider !== "auto" && list.includes(defaultProvider)) {
          setProvider(defaultProvider);
        } else if (list.includes("ozow")) {
          setProvider("ozow");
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

      if (data.mode === "ozow" && data.form?.fields) {
        // Build and submit form to Ozow
        const form = document.createElement("form");
        form.method = data.form.method || "POST";
        form.action = data.form.action || "https://pay.ozow.com";
        form.style.display = "none";
        for (const [k, v] of Object.entries(
          data.form.fields as Record<string, string>,
        )) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = k;
          input.value = String(v);
          form.appendChild(input);
        }
        document.body.appendChild(form);
        form.submit();
        return;
      }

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

  const showPicker = available.length > 1;

  return (
    <div className={`space-y-3 ${className}`}>
      {showPicker && (
        <div className="grid grid-cols-2 gap-2">
          {available.includes("ozow") && (
            <button
              type="button"
              onClick={() => setProvider("ozow")}
              className={[
                "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition",
                provider === "ozow"
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-white/10 text-gray-300 hover:border-white/20",
              ].join(" ")}
            >
              <Building2 className="h-4 w-4" />
              Ozow EFT
            </button>
          )}
          {available.includes("stripe") && (
            <button
              type="button"
              onClick={() => setProvider("stripe")}
              className={[
                "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition",
                provider === "stripe"
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-white/10 text-gray-300 hover:border-white/20",
              ].join(" ")}
            >
              <CreditCard className="h-4 w-4" />
              Card (Stripe)
            </button>
          )}
          {available.includes("demo") && available.length === 1 && (
            <p className="col-span-2 text-center text-xs text-gray-500">
              Demo pay (add Stripe / Ozow keys for live payments)
            </p>
          )}
        </div>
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
        ) : provider === "ozow" ? (
          <Building2 className="h-4 w-4" />
        ) : (
          <CreditCard className="h-4 w-4" />
        )}
        {provider === "ozow"
          ? "Pay with Ozow"
          : provider === "stripe"
            ? "Pay with card"
            : "Pay now (demo)"}
      </Button>
      {error && (
        <p className="text-center text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
