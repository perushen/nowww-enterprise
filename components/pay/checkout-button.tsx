"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { apiFetch, useSession } from "@/lib/store";
import { useEffect, useRef, useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CheckoutProvider } from "@/lib/payment-provider-routing";

type Props = { bookingId: string; className?: string; defaultProvider?: CheckoutProvider | "auto" };
const CONNECTION_LOST = "Connection lost. Check this order’s payment status before trying again. Payment may still be processing.";
const identityKey = () => {
  const session = useSession.getState();
  return JSON.stringify([session.userId, session.email, session.role]);
};

/** A new booking/account mounts fresh state; late replies cannot open its predecessor's checkout. */
export function CheckoutButton(props: Props) {
  const userId = useSession(s => s.userId);
  const email = useSession(s => s.email);
  const role = useSession(s => s.role);
  const owner = JSON.stringify([userId, email, role]);
  return <OwnedCheckoutButton key={JSON.stringify([props.bookingId, owner])} {...props} owner={owner} />;
}

function OwnedCheckoutButton({ bookingId, className = "", defaultProvider, owner }: Props & { owner: string }) {
  const [provider, setProvider] = useState<CheckoutProvider | null>(null);
  const [checking, setChecking] = useState(true);
  const [testCrypto, setTestCrypto] = useState(false);
  const [cryptoOwned, setCryptoOwned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const stillOwned = () => mounted.current && identityKey() === owner;
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    apiFetch(`/api/checkout?bookingId=${encodeURIComponent(bookingId)}`, { signal: controller.signal, cache: "no-store" })
      .then(async res => { const data = await res.json(); if (!res.ok) throw new Error(data.error || "Payment options could not be loaded."); return data; })
      .then(data => {
        if (!active || identityKey() !== owner) return;
        setTestCrypto(data.x402Available === true);
        setCryptoOwned(data.x402Owned === true);
        const providers: CheckoutProvider[] = Array.isArray(data.available) ? data.available.filter((p: unknown) => p === "stripe" || p === "paystack" || p === "demo") : [];
        setProvider(defaultProvider && defaultProvider !== "auto" && providers.includes(defaultProvider) ? defaultProvider : providers[0] || null);
      })
      .catch(err => { if (active && identityKey() === owner) setError(err instanceof Error ? err.message : "Payment options could not be loaded. Please refresh to try again."); })
      .finally(() => { if (active && identityKey() === owner) setChecking(false); });
    return () => { active = false; controller.abort(); };
  }, [bookingId, defaultProvider, owner]);
  async function pay() {
    if (!provider || loading || !stillOwned()) return;
    setLoading(true);
    setError("");
    try {
      let res: Response;
      try { res = await apiFetch("/api/checkout", { method: "POST", body: JSON.stringify({ bookingId, provider }) }); }
      catch { throw new Error(CONNECTION_LOST); }
      let data;
      try { data = await res.json(); }
      catch { throw new Error(CONNECTION_LOST); }
      if (!stillOwned()) return;
      if (!res.ok || !data.url) throw new Error(data.error || "Checkout could not be opened.");
      if (data.provider === "stripe" || data.provider === "paystack") window.location.assign(safeCheckoutUrl(data.url, data.provider));
      else if (data.provider === "demo" && provider === "demo") {
        const url = new URL(data.url, window.location.origin);
        if (url.origin !== window.location.origin) throw new Error("Unexpected checkout address");
        window.location.assign(url.href);
      } else throw new Error("Unexpected payment provider. Check Orders before trying again.");
    } catch (err) {
      if (stillOwned()) { setError(err instanceof Error ? err.message : "Payment could not be checked. Check Orders before trying again."); setLoading(false); }
    }
  }
  return <div className={`space-y-3 ${className}`}>{!cryptoOwned && <Button size="lg" className="w-full" onClick={() => void pay()} disabled={checking || loading || !provider}>{checking || loading ? <Loader2 className="animate-spin" size={17} /> : <CreditCard size={17} />}{checking ? "Checking payment options…" : loading ? "Opening secure checkout…" : provider === "stripe" || provider === "paystack" ? "Continue to secure payment" : provider === "demo" ? "Simulate payment (local demo)" : "Payment unavailable"}</Button>}{!checking && (testCrypto || cryptoOwned) && <a className="block rounded-xl border border-foreground/20 px-4 py-3 text-center text-sm focus-visible:outline-2 focus-visible:outline-offset-4" href={`/checkout/x402?bookingId=${encodeURIComponent(bookingId)}`}>{cryptoOwned ? "Check original test crypto payment" : "Review test crypto payment"}</a>}{!provider && !checking && !error && !cryptoOwned && !testCrypto && <p className="text-xs text-muted text-center">Payments are not available at the moment. Check this order’s payment status in Orders.</p>}{error && <p role="alert" className="text-sm text-danger">{error}</p>}</div>;
}
