"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { AddressSearch } from "@/components/map/address-search";
import type { Place } from "@/lib/transport";
import { Bell } from "lucide-react";
import { PortalShell } from "@/components/portals/portal-shell";
import { Button } from "@/components/ui/button";
import { ChatOpenButton } from "@/components/chat/chat-open-button";
import { useSession, apiFetch } from "@/lib/store";
import { MERCHANT_CATEGORIES } from "@/lib/merchant-validation";
import { formatZar } from "@/lib/utils";

const nav = [
  { href: "/merchant", label: "Dashboard" },
  { href: "/merchant/documents", label: "Documents" },
  { href: "/join", label: "All portals" },
];

type Product = {
  id: string;
  name: string;
  price: number;
  category: string;
  available: boolean;
};

type Notif = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

export default function MerchantPortalPage() {
  const userId = useSession(s => s.userId);
  const role = useSession(s => s.role);
  return <MerchantDashboard key={`${userId}:${role}`} />;
}

function MerchantDashboard() {
  const session = useSession();
  const hydrated = useSyncExternalStore(
    useCallback(notify => useSession.persist.onFinishHydration(notify), []),
    () => useSession.persist.hasHydrated(),
    () => false,
  );
  const router = useRouter();
  const [pickupAddress,setPickupAddress]=useState("");
  const [pickupPlace,setPickupPlace]=useState<Place|null>(null);
  const [vendor, setVendor] = useState<{
    id: string;
    businessName: string;
    services: string[];
    approvalStatus?: string;
    approvalNote?: string | null;
    products?: Product[]; user?: { address?: Place };
  } | null>(null);
  const [demand, setDemand] = useState<
    Array<{
      id: string;
      type: string;
      total: number;
      status: string;
      paymentStatus?: string; merchantStatus?:string; fulfillment?:string; pickupCode?:string;
      aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number }> };
    }>
  >([]);
  const [metrics, setMetrics] = useState<{
    productCount: number;
    weekDemand: number;
    weekGmvPaid: number;
  } | null>(null);
  const [orderAlerts, setOrderAlerts] = useState<Notif[]>([]);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("Grocery");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signedIn = Boolean(session.userId && session.role === "VENDOR");

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    const [res, nRes] = await Promise.all([
      apiFetch("/api/vendors/me"),
      apiFetch("/api/notifications?take=12"),
    ]);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed");
      return;
    }
    setError(null);
    setVendor(data.vendor);
    setDemand(data.recentDemand || []);
    setMetrics(data.metrics || null);

    if (nRes.ok) {
      const nData = await nRes.json();
      const list: Notif[] = (nData.notifications || []).filter(
        (x: Notif) =>
          x.type === "ORDER_PLACED" ||
          x.type === "ORDER_PAID" ||
          !x.read,
      );
      setOrderAlerts(list.slice(0, 8));
    }
  }, [signedIn]);

  useEffect(() => {
    const initial = setTimeout(() => void refresh().catch(() => setError("Could not load your store. Please refresh.")), 0);
    const t = setInterval(() => void refresh().catch(() => setError("Connection lost. Reconnecting to your store…")), 4000);
    return () => { clearTimeout(initial); clearInterval(t); };
  }, [refresh]);

  const allowedCategories = Object.keys(MERCHANT_CATEGORIES).filter(c => vendor?.services.includes(MERCHANT_CATEGORIES[c as keyof typeof MERCHANT_CATEGORIES]));
  const selectedCategory = allowedCategories.includes(category) ? category : allowedCategories[0] || "";

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const res = await apiFetch("/api/vendors/products", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          name,
          price: Number(price),
          category: selectedCategory,
          available,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setName("");
      setPrice("");
      setEditingId(null);
      setAvailable(false);
      setNotice("Product saved. Hidden products are not offered to customers.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleProduct(p: Product) {
    setBusy(true); setError(null);
    try {
      const res = await apiFetch("/api/vendors/products", { method: "PATCH", body: JSON.stringify({ id: p.id, available: !p.available }) });
      const data = await res.json();
      if (!res.ok) throw Error(data.error || "Could not update availability");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update availability"); }
    finally { setBusy(false); }
  }
  function editProduct(p: Product) {
    setEditingId(p.id); setName(p.name); setPrice(String(p.price)); setCategory(p.category); setAvailable(p.available);
    document.getElementById("product-editor")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function savePickup(){if(!pickupPlace)return;setBusy(true);setError(null);try{const res=await apiFetch("/api/vendors/me",{method:"PATCH",body:JSON.stringify({pickup:pickupPlace})});const data=await res.json();if(!res.ok)throw new Error(data.error);await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not save pickup");}finally{setBusy(false);}}
  async function renewPickup(bookingId:string){setBusy(true);setError(null);try{const r=await apiFetch("/api/bookings/"+bookingId+"/otp",{method:"POST",body:JSON.stringify({action:"resend",stage:"pickup"})});const d=await r.json();if(!r.ok)throw Error(d.error);await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not renew pickup code");}finally{setBusy(false);}}
  async function acceptOrder(bookingId: string, action = "prepare") {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/vendors/orders/ack", {
        method: "POST",
        body: JSON.stringify({ bookingId, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not accept order");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (hydrated && !signedIn) router.replace("/onboard/merchant");
  }, [hydrated, signedIn, router]);

  if (!hydrated || !signedIn) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">
        Opening merchant onboarding…
      </div>
    );
  }

  return (
    <PortalShell title="Merchant" accent="#fbbf24" nav={nav}>
      <div className="space-y-8">
        <section className="card-surface p-5" aria-label="Store setup checklist">
          <h2 className="text-lg font-semibold">Prepare your store for the pilot</h2>
          <p className="mt-2 text-sm text-muted">Save your pickup, review your products and complete an operator-supervised test order before accepting customers.</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li>{vendor?.businessName ? "✓ Store account created" : "Store account pending"}</li>
            <li>{vendor?.user?.address?.address ? "✓ Pickup address saved" : "Pickup address required below"}</li>
            <li>{vendor?.products?.length ? `✓ ${vendor.products.length} products saved` : "Add your approved product list below"}</li>
            <li>{vendor?.products?.filter(p => p.available).length || 0} products visible to customers</li>
            <li>
              {vendor?.approvalStatus === "APPROVED"
                ? "✓ Approved by NOWWW — your catalogue is live"
                : vendor?.approvalStatus === "SUSPENDED"
                  ? "Account suspended. Contact your NOWWW operator."
                  : vendor?.approvalStatus === "REJECTED"
                    ? "Application not approved. Contact your NOWWW operator."
                    : "Application submitted — awaiting NOWWW approval. Your catalogue is not yet visible to customers."}
            </li>
          </ul>
          {vendor?.approvalNote && (
            <p className="mt-3 text-sm text-muted">Operator note: {vendor.approvalNote}</p>
          )}
          <p className="mt-3 text-sm text-muted">New products start hidden. Publish only after checking names, prices and availability.</p>
        </section>
        {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
        <section className="card-surface p-5"><h2 className="text-lg mb-3">Delivery pickup address</h2><p className="text-sm text-muted mb-3">{vendor?.user?.address?.address || "Set your store address before customers can request delivery."}</p><AddressSearch label="Store pickup" value={pickupAddress} onChange={v=>{setPickupAddress(v);setPickupPlace(null);}} onSelect={setPickupPlace} placeholder="Choose your store address"/><button className="action-primary mt-3" disabled={!pickupPlace||busy} onClick={()=>void savePickup()}>Save pickup address</button></section>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              <span className="text-[11px] font-medium text-primary">
                Live · stores ecosystem
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">
              {vendor?.businessName || "Your store"}
            </h1>
            <p className="mt-1 text-sm text-muted">
              Verticals: {(vendor?.services || []).join(", ") || "—"}
            </p>
          </div>
        </div>

        {metrics && (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                Products
              </p>
              <p className="mt-1 text-xl font-bold">{metrics.productCount}</p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                Demand 7d
              </p>
              <p className="mt-1 text-xl font-bold">{metrics.weekDemand}</p>
            </div>
            <div className="card-surface p-4 text-center">
              <p className="text-[10px] uppercase tracking-wider text-muted">
                Paid GMV
              </p>
              <p className="mt-1 text-sm font-bold text-primary">
                {formatZar(metrics.weekGmvPaid)}
              </p>
            </div>
          </div>
        )}

        {error && (
          <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-warning" role="alert">
            {error}
          </p>
        )}

        {orderAlerts.length > 0 && (
          <section className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-100">
              <Bell className="h-4 w-4" />
              Live order alerts
            </h2>
            <ul className="space-y-2">
              {orderAlerts.map((a) => (
                <li key={a.id} className="text-sm text-amber-50/90">
                  <span className="font-medium">{a.title}</span>
                  <span className="text-warning/70"> - {a.body}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 id="product-editor" className="mb-3 text-lg font-semibold">{editingId ? "Edit product" : "Add product"}</h2>
            <form onSubmit={addProduct} className="card-surface space-y-3 p-5">
              <input
                className="input-field"
                aria-label="Product name"
                maxLength={160}
                placeholder="Product name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <input
                className="input-field"
                aria-label="Price (ZAR)"
                min="0.50" max="100000"
                placeholder="Price (ZAR)"
                type="number"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
              <select
                className="input-field appearance-none"
                aria-label="Product category"
                value={selectedCategory}
                onChange={(e) => setCategory(e.target.value)}
              >
                {allowedCategories.map((c) => (
                  <option key={c} value={c} className="bg-background">
                    {c}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={available} onChange={e => setAvailable(e.target.checked)} />Make available to customers</label>
              {editingId && <button type="button" className="text-sm underline" onClick={() => { setEditingId(null); setName(""); setPrice(""); setAvailable(false); }}>Cancel editing</button>}
              <Button type="submit" disabled={busy || !selectedCategory} className="w-full">
                {editingId ? "Save changes" : "Save product"}
              </Button>
            </form>
          </div>

          <div>
            <h2 className="mb-3 text-lg font-semibold">Live demand</h2>
            <p className="mb-3 text-xs text-muted">
              Orders assigned to your store. Accept to notify the customer that your
              store is preparing.
            </p>
            <ul className="space-y-2">
              {demand.length === 0 && (
                <li className="rounded-xl border border-dashed border-foreground/10 px-4 py-6 text-center text-sm text-muted">
                  No recent demand yet. Ensure your verticals are set and
                  products are listed.
                </li>
              )}
              {demand.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/10 bg-foreground/[0.02] px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {d.type} · {d.merchantStatus || d.status}
                    </p>
                    <p className="text-[11px] text-muted">
                      {d.paymentStatus || "UNPAID"} · {d.id.slice(0, 10)}…
                      {d.fulfillment==="delivery" && d.merchantStatus==="READY" && d.pickupCode && <span className="block">Pickup code: {d.pickupCode}. Share only with your assigned General at handover. <button type="button" disabled={busy} className="underline" onClick={()=>void renewPickup(d.id)}>Refresh pickup code</button></span>}
{d.aiAgentLog?.items?.map((item, i) => <span className="block" key={i}>{item.quantity} × {item.name}</span>)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {/* "We are out of the 2l, is 1l alright" — the question that
                        otherwise becomes a refund. */}
                    {d.paymentStatus === "PAID" && <ChatOpenButton bookingId={d.id} kind="CUSTOMER_MERCHANT" label="Message" variant="ghost" />}
                    {d.merchantStatus === "PREPARING" && <Button size="sm" disabled={busy} onClick={() => void acceptOrder(d.id, "ready")}>Ready for pickup</Button>}
                    <span className="font-semibold text-primary">
                      {formatZar(d.total)}
                    </span>
                    {d.paymentStatus === "PAID" && d.merchantStatus === "PENDING" && (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void acceptOrder(d.id)}
                      >
                        Accept & prepare
                      </Button>
                    )}
                  </div>
                  {d.paymentStatus === "PAID" && (
                    <div className="w-full">
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold">Your products</h2>
          {(vendor?.products || []).length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-muted">
              No products yet. Add your approved food or grocery catalogue above.
            </div>
          ) : (
            <ul className="space-y-2">
              {(vendor?.products || []).map((p) => (
                <li
                  key={p.id}
                  className="card-surface flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-muted">
                      {p.category} · {p.available ? "Available" : "Hidden"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-primary">
                      {formatZar(p.price)}
                    </span>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => editProduct(p)}>Edit</Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void toggleProduct(p)}
                    >
                      {p.available ? "Hide" : "Show"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
