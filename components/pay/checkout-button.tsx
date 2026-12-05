"use client";
import { safeCheckoutUrl } from "@/lib/checkout-url";
import { useCallback, useEffect, useState } from "react";
import { CashLiveChoice } from "@/components/pay/cash-live-choice";
import { CashRehearsalChoice } from "@/components/pay/cash-rehearsal-choice";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
type Provider = "stripe" | "paystack" | "demo";
/**
 * A dropped connection at the pay button showed "Failed to fetch". This call
 * only opens the provider's hosted page -- nothing is charged until the
 * customer completes it there, and a second attempt on a paid order is refused
 * ("Already paid") -- so the message can say plainly that no money moved.
 */
const CONNECTION_LOST = "No connection. Nothing has been charged — payment only happens on the secure payment page. Check your signal and try again.";
export function CheckoutButton({ bookingId, className = "", defaultProvider }: { bookingId: string; className?: string; defaultProvider?: Provider | "auto" }) {
  const [provider, setProvider] = useState<Provider | null>(null);
  const [checking, setChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cashEnabled, setCashEnabled] = useState(false);
  const [liveCashEnabled, setLiveCashEnabled] = useState(false);
  const [liveCashBlock, setLiveCashBlock] = useState<"checking" | "reviewing" | "selected" | null>(null);
  const [cashSelected, setCashSelected] = useState(false);
  const confirmCashSelection = useCallback(() => setCashSelected(true), []);
  useEffect(() => { let active = true; fetch("/api/checkout").then(async (res) => { if (!res.ok) throw new Error(); return res.json(); }).then((data) => { if (!active) return; setCashEnabled(data.cashRehearsal === true); setLiveCashEnabled(data.cashLive === true); setLiveCashBlock(data.cashLive === true ? "checking" : null); const providers: Provider[] = Array.isArray(data.available) ? data.available.filter((p: string) => p === "stripe" || p === "paystack" || p === "demo") : []; setProvider(defaultProvider && defaultProvider !== "auto" && providers.includes(defaultProvider) ? defaultProvider : providers[0] || null); }).catch(() => { if (active) setError("Payment options could not be loaded. Please refresh to try again."); }).finally(() => { if (active) setChecking(false); }); return () => { active = false; }; }, [defaultProvider]);
  async function pay() { if (!provider || loading || cashSelected || liveCashBlock) return; setLoading(true); setError(""); try { let res: Response; try { res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId, provider }) }); } catch { throw new Error(CONNECTION_LOST); } const data = await res.json(); if (!res.ok || !data.url) throw new Error(data.error || "Checkout could not be opened."); if (data.provider === "stripe" || data.provider === "paystack") window.location.assign(safeCheckoutUrl(data.url,data.provider)); else { const url=new URL(data.url,window.location.origin); if(url.origin!==window.location.origin)throw new Error("Unexpected checkout address"); window.location.assign(url.href); } } catch (e) { setError(e instanceof Error ? e.message : "Payment failed"); setLoading(false); } }
  return <div className={`space-y-3 ${className}`}><Button size="lg" className="w-full" onClick={() => void pay()} disabled={checking || loading || !provider || cashSelected || liveCashBlock !== null}>{checking || loading ? <Loader2 className="animate-spin" size={17} /> : <CreditCard size={17} />}{cashSelected || liveCashBlock === "selected" ? "Online payment unavailable for this order" : liveCashBlock ? "Checking cash payment choice…" : checking ? "Checking payment options…" : loading ? "Opening secure checkout…" : provider === "stripe" || provider === "paystack" ? "Continue to secure payment" : provider === "demo" ? "Simulate payment (local demo)" : "Payment unavailable"}</Button>{!provider && !checking && !error && !liveCashEnabled && <p className="text-xs text-muted text-center">Payments are not available at the moment. Your request remains unpaid.</p>}{error && <p role="alert" className="text-sm text-danger">{error}</p>}{liveCashEnabled && <CashLiveChoice key={bookingId} bookingId={bookingId} cardBusy={loading} onBlockCard={setLiveCashBlock} />}{cashEnabled && !liveCashEnabled && <CashRehearsalChoice key={bookingId} bookingId={bookingId} cardBusy={loading} onSelected={confirmCashSelection} />}</div>;
}
