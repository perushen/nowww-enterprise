"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Car,
  Package,
  ShoppingCart,
  Plane,
  Hotel,
  Pill,
  MapPin,
  Loader2,
  CheckCircle2,
  Wine,
  Leaf,
  Shirt,
  Heart,
} from "lucide-react";
import { AppShell } from "@/components/site/app-shell";
import { Button } from "@/components/ui/button";
import { CheckoutButton } from "@/components/pay/checkout-button";
import { LiveMap } from "@/components/map/live-map";
import { SuccessBurst } from "@/components/wow/success-burst";
import { useSession } from "@/lib/store";
import { isAgeGated } from "@/lib/service-types";

type ServiceKey =
  | "RIDE"
  | "DELIVERY"
  | "GROCERY"
  | "PHARMACY"
  | "LIQUOR"
  | "CANNABIS"
  | "FASHION"
  | "BEAUTY"
  | "HOTEL"
  | "FLIGHT";

const services: {
  key: ServiceKey;
  label: string;
  description: string;
  icon: typeof Car;
  base: number;
  ageGated?: boolean;
}[] = [
  { key: "RIDE", label: "Ride", description: "Point to point", icon: Car, base: 65 },
  { key: "GROCERY", label: "Feed", description: "Groceries and meals", icon: ShoppingCart, base: 35 },
  { key: "FASHION", label: "Fashion", description: "Apparel & sneakers", icon: Shirt, base: 95 },
  { key: "BEAUTY", label: "Beauty", description: "Skincare & makeup", icon: Heart, base: 85 },
  { key: "PHARMACY", label: "Pharma", description: "Scripts & wellness", icon: Pill, base: 40 },
  { key: "LIQUOR", label: "Liquor", description: "Wine & spirits · 18+", icon: Wine, base: 120, ageGated: true },
  { key: "CANNABIS", label: "Cannabis", description: "Licensed · 18+", icon: Leaf, base: 180, ageGated: true },
  { key: "DELIVERY", label: "Delivery", description: "Parcels and food", icon: Package, base: 45 },
  { key: "HOTEL", label: "Stay", description: "Hotels and short stays", icon: Hotel, base: 890 },
  { key: "FLIGHT", label: "Fly", description: "Domestic flights", icon: Plane, base: 1200 },
];

function OrderForm() {
  const search = useSearchParams();
  const router = useRouter();
  const session = useSession();
  const cartTotal = session.cartTotal();

  const typeParam = (search.get("type") || "RIDE").toUpperCase() as ServiceKey;
  const promptParam = search.get("prompt") || session.lastPrompt || "";
  const merchantName = search.get("merchant") || "";
  const vendorId = search.get("vendor") || "";

  const [service, setService] = useState<ServiceKey>(
    services.some((s) => s.key === typeParam) ? typeParam : "RIDE",
  );
  const [pickup, setPickup] = useState("Umhlanga Rocks");
  const [dropoff, setDropoff] = useState("Durban CBD");
  const [notes, setNotes] = useState(
    merchantName
      ? `Order from ${merchantName}${promptParam ? ` - ${promptParam}` : ""}`
      : promptParam,
  );
  const [name, setName] = useState(session.name);
  const [email, setEmail] = useState(session.email);
  const [phone, setPhone] = useState(session.phone);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  useEffect(() => {
    if (services.some((s) => s.key === typeParam)) setService(typeParam);
  }, [typeParam]);

  useEffect(() => {
    if (promptParam) setNotes(promptParam);
  }, [promptParam]);

  useEffect(() => {
    setAgeConfirmed(false);
  }, [service]);

  const selected = useMemo(
    () => services.find((s) => s.key === service)!,
    [service],
  );

  const needsAge = isAgeGated(service);

  const estimate = useMemo(() => {
    if (service === "GROCERY" && cartTotal > 0) return cartTotal + 35;
    return Math.round(selected.base * 1.15);
  }, [selected, service, cartTotal]);

  async function getAi() {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch("/api/ai/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userLocation: pickup,
          city: session.city || "Durban",
          preferences: [service, notes].filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "AI failed");
      const rec = data.recommendations;
      if (typeof rec === "string") setAiText(rec);
      else if (rec?.summary) {
        setAiText(
          [
            rec.summary,
            ...(rec.recommendations ?? []).map(
              (r: { title?: string; reason?: string }) =>
                `• ${r.title ?? "Option"}: ${r.reason ?? ""}`,
            ),
          ].join("\n"),
        );
      } else setAiText(JSON.stringify(rec, null, 2));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "AI failed");
    } finally {
      setAiLoading(false);
    }
  }

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    if (needsAge && !ageConfirmed) {
      setSubmitError("Confirm you are 18+ for liquor and cannabis orders.");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      session.setProfile({ name, email, phone });
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: service,
          total: estimate,
          userName: name || undefined,
          userEmail: email || undefined,
          userPhone: phone || undefined,
          pickup: { address: pickup, city: session.city || "Durban" },
          dropoff: { address: dropoff, city: session.city || "Durban" },
          aiAgentLog: {
            notes,
            cart: session.cart,
            aiText,
            ageConfirmed: needsAge ? ageConfirmed : undefined,
            estimatedAt: new Date().toISOString(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Booking failed");
      session.clearCart();
      setBookingId(data.booking.id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Order failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (bookingId) {
    return (
      <div className="relative mx-auto max-w-lg space-y-6 px-4 py-12 sm:px-6">
        <SuccessBurst active />
        <div className="text-center">
          <div className="success-pulse mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/15">
            <CheckCircle2 className="h-12 w-12 text-primary" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">You&apos;re booked</h2>
          <p className="mt-2 text-gray-400">
            Ref <code className="text-primary">{bookingId}</code>
          </p>
          <p className="mt-1 text-sm text-gray-500">
            {service} · R {estimate.toFixed(2)} · UNPAID
          </p>
        </div>
        <LiveMap bookingId={bookingId} height={220} />
        <CheckoutButton bookingId={bookingId} />
        <div className="flex flex-wrap justify-center gap-3">
          <Button variant="outline" onClick={() => router.push("/orders")}>
            View orders
          </Button>
          <Button variant="ghost" onClick={() => setBookingId(null)}>
            New order
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={placeOrder}
      className="container-app grid max-w-6xl gap-8 py-8 sm:py-10 lg:grid-cols-[1.2fr_0.8fr]"
    >
      <div className="space-y-8">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            Universal checkout
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Order anything
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-500">
            Rides, beauty, liquor, cannabis, fashion, pharma and more - one
            network, ZAR pricing.
          </p>
          {merchantName && (
            <p className="mt-3 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-sm text-primary">
              Ordering from <strong>{merchantName}</strong>
              {vendorId ? (
                <span className="text-primary/70"> · merchant on nowww</span>
              ) : null}
            </p>
          )}
        </div>

        <section>
          <h2 className="mb-3 text-sm font-medium text-zinc-400">Service</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {services.map(({ key, label, description, icon: Icon, ageGated }) => {
              const active = service === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setService(key)}
                  className={[
                    "relative rounded-2xl border p-3 text-left transition",
                    active
                      ? "border-primary bg-primary/10"
                      : "border-white/10 bg-white/[0.03] hover:border-white/20",
                  ].join(" ")}
                >
                  {ageGated && (
                    <span className="absolute right-2 top-2 age-badge">18+</span>
                  )}
                  <Icon
                    className={[
                      "mb-2 h-5 w-5",
                      active ? "text-primary" : "text-zinc-400",
                    ].join(" ")}
                  />
                  <p className="text-sm font-semibold">{label}</p>
                  <p className="text-[11px] text-zinc-500">{description}</p>
                </button>
              );
            })}
          </div>
        </section>

        {needsAge && (
          <section className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] p-4">
            <p className="text-sm font-semibold text-amber-200">
              Age verification required
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Liquor and cannabis are 18+ only. A valid ID must be shown on
              delivery. Please consume responsibly.
            </p>
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={ageConfirmed}
                onChange={(e) => setAgeConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-white/20 bg-black accent-primary"
              />
              <span>I confirm I am 18 years or older</span>
            </label>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-sm font-medium text-gray-400">Locations</h2>
          <label className="block space-y-1.5 text-sm">
            <span className="flex items-center gap-1.5 text-gray-400">
              <MapPin className="h-3.5 w-3.5 text-primary" /> Pickup
            </span>
            <input
              className="input-field"
              value={pickup}
              onChange={(e) => setPickup(e.target.value)}
              required
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="flex items-center gap-1.5 text-gray-400">
              <MapPin className="h-3.5 w-3.5 text-primary" /> Dropoff
            </span>
            <input
              className="input-field"
              value={dropoff}
              onChange={(e) => setDropoff(e.target.value)}
              required
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-gray-400">Notes / AI prompt</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full rounded-[var(--radius-md)] border border-white/12 bg-white/[0.03] px-3.5 py-3 text-sm outline-none focus:border-primary"
              placeholder="What do you need?"
            />
          </label>
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1.5 text-sm">
            <span className="text-gray-400">Name</span>
            <input
              className="input-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-gray-400">Email</span>
            <input
              type="email"
              className="input-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            <span className="text-gray-400">Phone</span>
            <input
              className="input-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        </section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="card-surface p-5">
          <h2 className="mb-4 font-semibold">Summary</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-400">Service</dt>
              <dd>{selected.label}</dd>
            </div>
            {session.cart.length > 0 && (
              <div className="flex justify-between">
                <dt className="text-gray-400">Cart items</dt>
                <dd>{session.cart.length}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-white/10 pt-2 text-base">
              <dt className="text-gray-400">Est. total</dt>
              <dd className="font-bold text-primary">R {estimate.toFixed(2)}</dd>
            </div>
          </dl>
          <div className="mt-5 space-y-2">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={getAi}
              disabled={aiLoading}
            >
              {aiLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Ask Grok
            </Button>
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting || (needsAge && !ageConfirmed)}
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Confirm
            </Button>
            {needsAge && (
              <p className="text-center text-[11px] text-zinc-500">
                ID check on delivery · licensed partners only
              </p>
            )}
          </div>
          {submitError && (
            <p className="mt-3 text-sm text-red-400">{submitError}</p>
          )}
        </div>

        {(aiText || aiError) && (
          <div className="card-surface border-primary/20 p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">
              AI recommendations
            </p>
            {aiError && <p className="text-sm text-red-400">{aiError}</p>}
            {aiText && (
              <pre className="whitespace-pre-wrap font-sans text-sm text-gray-300">
                {aiText}
              </pre>
            )}
          </div>
        )}
      </aside>
    </form>
  );
}

export default function OrderPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="flex justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        }
      >
        <OrderForm />
      </Suspense>
    </AppShell>
  );
}
