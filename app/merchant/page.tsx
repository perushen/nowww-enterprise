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
import { ConfirmPrices } from "@/components/merchant/confirm-prices";
import { MerchantOperatingControls } from "@/components/merchant/operating-controls";
import { MerchantPayouts } from "@/components/merchant/payouts";
import { ArrivalAlerts, useArrivalChime } from "@/components/portal/arrival-alerts";
import { MERCHANT_CATEGORIES, MAX_DESCRIPTION } from "@/lib/merchant-validation";
import { AISLES } from "@/lib/aisles";
import { ProductPhoto } from "@/components/merchant/product-photo";
import { MerchantSubstitutionReview } from "@/components/merchant/substitution-review";
import { PartialFulfilmentReview } from "@/components/merchant/partial-review";
import { formatZar } from "@/lib/utils";
import { typeLabel } from "@/components/admin/labels";
import { merchantOrderLabel, merchantTabTitle, placedAgo, waitingForMerchant } from "@/lib/merchant-orders";
import { DashboardSync, dashboardData, useDashboardSync } from "@/components/portal/dashboard-sync";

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
  /** False for a pilot proposal's indicative price, until the owner saves it. */
  priceConfirmed?: boolean;
  description?: string | null;
  aisle?: string | null;
  imageUrl?: string | null;
  stockRemaining?: number | null;
  variantLabel?: string | null;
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
    /** A pilot proposal: listed, and not taking orders until an operator switches it live. */
    proposalOnly?: boolean;
    products?: Product[]; user?: { address?: Place };
  } | null>(null);
  const [demand, setDemand] = useState<
    Array<{
      id: string;
      type: string;
      total: number;
      status: string;
      paymentStatus?: string; merchantStatus?:string; fulfillment?:string; pickupCode?:string; createdAt?: string;
      aiAgentLog?: { fulfillment?: string; items?: Array<{ name: string; quantity: number; variantLabel?: string; substitutedFrom?: string; omittedQuantity?: number }> };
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
  const [description, setDescription] = useState("");
  const [aisle, setAisle] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [stockCount, setStockCount] = useState("");
  const [variantLabel, setVariantLabel] = useState("");
  const [collectionCodes, setCollectionCodes] = useState<Record<string, string>>({});

  const signedIn = Boolean(session.userId && session.role === "VENDOR");

  const loadDashboard = useCallback(async (signal: AbortSignal) => {
    const [store, notifications] = await Promise.allSettled([
      dashboardData<{ vendor: typeof vendor; recentDemand?: typeof demand; metrics?: typeof metrics }>("/api/vendors/me", signal, "Could not load your store."),
      dashboardData<{ notifications?: Notif[] }>("/api/notifications?take=12", signal, "Order alerts could not be updated."),
    ]);
    if (signal.aborted) return null;
    if (store.status === "fulfilled") {
      setVendor(store.value.vendor);
      setDemand(store.value.recentDemand || []);
      setMetrics(store.value.metrics || null);
    }
    if (notifications.status === "fulfilled") {
      const nData = notifications.value;
      const list: Notif[] = (nData.notifications || []).filter(
        (x: Notif) =>
          x.type === "ORDER_PLACED" ||
          x.type === "ORDER_PAID" ||
          !x.read,
      );
      setOrderAlerts(list.slice(0, 8));
    }
    const failed = [store, notifications].filter(r => r.status === "rejected");
    return failed.length ? failed.map(r => r.reason instanceof Error ? r.reason.message : "Dashboard updates unavailable.").join(" ") : null;
  }, []);
  const { refresh, syncError, lastUpdated } = useDashboardSync(signedIn, loadDashboard);

  // The orders that need the merchant now, first on the page and in the tab.
  const waiting = demand.filter(waitingForMerchant);
  useArrivalChime(waiting.map((d) => d.id), vendor !== null);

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
          // Sent even when empty, so clearing a field while editing clears it.
          description,
          aisle: aisle || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setName("");
      setPrice("");
      setEditingId(null);
      setAvailable(false);
      setDescription("");
      setAisle("");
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
    // Seeded products say "grocery"; the form's choices are capitalised, and an
    // unmatched value fell back to the first choice, quietly re-filing it as Food.
    setEditingId(p.id); setName(p.name); setPrice(String(p.price)); setCategory(allowedCategories.find((c) => c.toLowerCase() === p.category.toLowerCase()) ?? p.category); setAvailable(p.available);
    setDescription(p.description ?? ""); setAisle(p.aisle ?? "");
    setStockCount(p.stockRemaining == null ? "" : String(p.stockRemaining)); setVariantLabel(p.variantLabel ?? "");
    document.getElementById("product-editor")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function saveInventory() {
    if (!editingId) return;
    setBusy(true); setError(null); setNotice("");
    try {
      const response = await apiFetch("/api/vendors/products/stock", { method: "PATCH", body: JSON.stringify({ productId: editingId, stockRemaining: stockCount.trim() ? Number(stockCount) : null, variantLabel }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save stock");
      setNotice(data.availabilityMode === "finite" ? "Available units and SKU variant saved. Existing holds are excluded from this count." : "Merchant-managed availability saved. No finite stock count is claimed.");
      await refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "Could not save stock"); }
    finally { setBusy(false); }
  }

  /**
   * Loading a catalogue from a spreadsheet, because adding thirty products one
   * at a time is what actually stops a merchant finishing onboarding.
   *
   * The file is sent as text and the server decides everything. Nothing is
   * parsed or validated here: a second set of rules in the browser would
   * disagree with the server's the first time either changed, and the
   * disagreement would be about prices.
   */
  const [importing, setImporting] = useState(false);
  const [importProblems, setImportProblems] = useState<{ line: number; reason: string }[]>([]);

  async function importCatalogue(file: File) {
    setImporting(true); setError(null); setNotice(""); setImportProblems([]);
    try {
      const res = await apiFetch("/api/vendors/products/import", {
        method: "POST",
        headers: { "Content-Type": "text/csv" },
        body: await file.text(),
      });
      const data = await res.json();
      if (res.status === 422 && Array.isArray(data.problems)) {
        // Nothing was written. The line numbers match the merchant's own file.
        setImportProblems(data.problems);
        setError(data.message || "Nothing was imported.");
        return;
      }
      if (!res.ok) throw new Error(data.error || "That catalogue could not be imported.");
      setNotice(`${data.imported} products imported. Check the list below before customers see them.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That catalogue could not be imported.");
    } finally { setImporting(false); }
  }

  async function downloadTemplate() {
    try {
      const res = await apiFetch("/api/vendors/products/import");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not fetch the template");
      const url = URL.createObjectURL(new Blob([data.template], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url; a.download = "nowww-products.csv"; a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fetch the template");
    }
  }

  async function savePickup(){if(!pickupPlace)return;setBusy(true);setError(null);try{const res=await apiFetch("/api/vendors/me",{method:"PATCH",body:JSON.stringify({pickup:pickupPlace})});const data=await res.json();if(!res.ok)throw new Error(data.error);await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not save pickup");}finally{setBusy(false);}}
  async function renewPickup(bookingId:string){setBusy(true);setError(null);try{const r=await apiFetch("/api/bookings/"+bookingId+"/otp",{method:"POST",body:JSON.stringify({action:"resend",stage:"pickup"})});const d=await r.json();if(!r.ok)throw Error(d.error);await refresh();}catch(e){setError(e instanceof Error?e.message:"Could not renew pickup code");}finally{setBusy(false);}}
  async function verifyCollection(bookingId: string) {
    setBusy(true); setError(null); setNotice("");
    try {
      const response = await apiFetch("/api/vendors/orders/collect", { method: "POST", body: JSON.stringify({ bookingId, code: collectionCodes[bookingId] || "" }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not verify collection");
      setCollectionCodes(current => { const next = { ...current }; delete next[bookingId]; return next; });
      setNotice("Collection verified. The customer receipt is ready.");
      await refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "Could not verify collection"); }
    finally { setBusy(false); }
  }
  async function acceptOrder(bookingId: string, action = "prepare", reason?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/vendors/orders/ack", {
        method: "POST",
        body: JSON.stringify({ bookingId, action, ...(reason ? { reason } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not accept order");
      if (action === "reject") {
        setRejectingId(null); setRejectionReason("");
        setNotice(data.refundStatus === "verified" ? "Order rejected. The payment provider verified the refund." : "Order rejected. Your reason is with an operator; the refund still needs provider verification. Do not hand over this order.");
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const sessionUserId = session.userId;
  const setProfile = session.setProfile;
  useEffect(() => {
    if (!hydrated || signedIn) return;
    if (!sessionUserId) { router.replace("/onboard/merchant"); return; }
    // The role is remembered in this browser and refreshed only at sign-in. An
    // owner linked to their store while signed in as a customer still reads as
    // a customer here, and was sent to merchant onboarding -- whose form
    // rewrites the store it found. Ask the server, which knows the role now.
    let active = true;
    void apiFetch("/api/vendors/me")
      .then((res) => {
        if (!active) return;
        if (res.ok) setProfile({ role: "VENDOR" });
        else router.replace("/onboard/merchant");
      })
      .catch(() => { if (active) router.replace("/onboard/merchant"); });
    return () => { active = false; };
  }, [hydrated, signedIn, sessionUserId, setProfile, router]);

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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              <span className="text-[11px] font-medium text-primary">
                Merchant dashboard
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">
              {vendor?.businessName || "Your store"}
            </h1>
            <p className="mt-1 text-sm text-muted">
              Verticals: {(vendor?.services || []).map(typeLabel).join(", ") || "—"}
            </p>
          </div>
        </div>

        <DashboardSync error={syncError} lastUpdated={lastUpdated} onRetry={refresh} />
        {/* React's <title>, as Next's docs advise for client components: it
            puts the count in the browser tab, so a waiting order shows even
            when the portal is not the tab in front. */}
        {waiting.length > 0 && <title>{merchantTabTitle(waiting.length)}</title>}
        {waiting.length > 0 && (
          <section role="alert" aria-label="Paid orders waiting for you" className="rounded-2xl border-2 border-amber-500/60 bg-amber-500/10 p-5">
            <h2 className="text-lg font-semibold">
              {waiting.length === 1 ? "A paid order is waiting for you" : `${waiting.length} paid orders are waiting for you`}
            </h2>
            <p className="mt-1 text-sm">The customer has paid. Accept to start preparing, and they are told straight away.</p>
            <ul className="mt-3 space-y-2">
              {waiting.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-2.5">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{d.aiAgentLog?.items?.map((i) => `${i.quantity} × ${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ""}`).join(", ") || "Order"}</p>
                    <p className="text-xs text-muted">
                      {formatZar(d.total)} · {d.fulfillment === "delivery" ? "Delivery" : "Collection"}{d.createdAt ? ` · placed ${placedAgo(d.createdAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={busy} onClick={() => void acceptOrder(d.id)}>Accept & prepare</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => { setRejectingId(d.id); setRejectionReason(""); }}>Cannot fulfil</Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {rejectingId && <form className="surface-panel space-y-3 p-5" onSubmit={event => { event.preventDefault(); void acceptOrder(rejectingId, "reject", rejectionReason.trim()); }}>
          <h2 className="font-semibold">Cannot fulfil order {rejectingId.slice(-6).toUpperCase()}?</h2>
          <p id="reject-order-help" className="text-sm text-muted">This cancels the whole order and requests a full refund. The refund remains unconfirmed until the provider verifies it. Your reason goes to an operator. Ready or assigned orders must be resolved through support.</p>
          <label className="block text-sm" htmlFor="reject-order-reason">Reason for declining</label>
          <textarea id="reject-order-reason" aria-describedby="reject-order-help" className="w-full rounded-lg border border-foreground/10 bg-background/40 p-3" minLength={10} maxLength={1000} required disabled={busy} value={rejectionReason} onChange={event => setRejectionReason(event.target.value)} />
          <div className="flex gap-2"><Button type="submit" disabled={busy || rejectionReason.trim().length < 10}>Reject order & request refund</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { setRejectingId(null); setRejectionReason(""); }}>Keep order</Button></div>
        </form>}
        <MerchantOperatingControls />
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

        <ArrivalAlerts what="paid orders" />
        <section className="card-surface p-5" aria-label="Store setup checklist">
          <h2 className="text-lg font-semibold">Prepare your store for the pilot</h2>
          <p className="mt-2 text-sm text-muted">Save your pickup, review your products and complete an operator-supervised test order before accepting customers.</p>
          <ul className="mt-3 space-y-2 text-sm">
            <li>{vendor?.businessName ? "✓ Store account created" : "Store account pending"}</li>
            <li>{vendor?.user?.address?.address ? "✓ Pickup address saved" : "Pickup address required below"}</li>
            <li>{vendor?.products?.length ? `✓ ${vendor.products.length} ${vendor.products.length === 1 ? "product" : "products"} saved` : "Add your approved product list below"}</li>
            <li>{(() => { const visible = vendor?.products?.filter(p => p.available).length || 0; return `${visible} ${visible === 1 ? "product" : "products"} visible to customers`; })()}</li>
            {(() => {
              const unconfirmed = vendor?.products?.filter(p => p.priceConfirmed === false).length || 0;
              return unconfirmed ? <li>{`${unconfirmed} ${unconfirmed === 1 ? "price" : "prices"} still to confirm — Edit each, check it and save`}</li> : null;
            })()}
            <li>
              {/* Checked first: a pilot proposal is approved to be shown, and
                  told it was "live" while checkout refused every order. */}
              {vendor?.proposalOnly
                ? "Pilot — not taking orders yet. Your NOWWW operator switches your store live once your documents, pickup and prices are confirmed."
                : vendor?.approvalStatus === "APPROVED"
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
        <ConfirmPrices products={(vendor?.products ?? []).filter((p) => p.priceConfirmed === false)} onDone={refresh} />
        {!vendor?.proposalOnly && <MerchantPayouts />}
        {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
        <section className="card-surface p-5">
          <h2 className="mb-1 text-lg font-semibold">Import your catalogue</h2>
          <p className="mb-3 text-sm text-muted">
            Upload a CSV with <code>name</code>, <code>price</code> and <code>category</code> columns,
            and optionally <code>description</code> and <code>aisle</code>.
            Nothing is saved unless every row is valid, so a file with mistakes changes nothing and tells you which lines to fix.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="action-primary cursor-pointer">
              {importing ? "Importing…" : "Choose CSV file"}
              <input
                type="file" accept=".csv,text/csv" className="hidden" disabled={importing}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // Cleared so choosing the same corrected file again still fires.
                  e.target.value = "";
                  if (file) void importCatalogue(file);
                }}
              />
            </label>
            <button type="button" className="action-secondary" onClick={() => void downloadTemplate()}>
              Download template
            </button>
          </div>
          {importProblems.length > 0 && (
            <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
              <p className="mb-2 text-sm font-medium">Nothing was imported. Fix these rows and upload again:</p>
              <ul className="space-y-1 text-sm text-muted">
                {importProblems.map((p) => (
                  <li key={p.line}>Line {p.line}: {p.reason}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <section className="card-surface p-5"><h2 className="text-lg mb-3">Delivery pickup address</h2><p className="text-sm text-muted mb-3">{vendor?.user?.address?.address || "Set your store address before customers can request delivery."}</p><AddressSearch label="Store pickup" value={pickupAddress} onChange={v=>{setPickupAddress(v);setPickupPlace(null);}} onSelect={setPickupPlace} placeholder="Choose your store address"/><button className="action-primary mt-3" disabled={!pickupPlace||busy} onClick={()=>void savePickup()}>Save pickup address</button></section>


        {error && (
          <p className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-warning" role="alert">
            {error}
          </p>
        )}

        {orderAlerts.length > 0 && (
          <section className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-warning">
              <Bell className="h-4 w-4" />
              Live order alerts
            </h2>
            <ul className="space-y-2">
              {orderAlerts.map((a) => (
                <li key={a.id} className="text-sm text-foreground">
                  <span className="font-medium">{a.title}</span>
                  <span className="text-muted"> — {a.body}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="grid gap-6 lg:grid-cols-2">
          <div>
            <h2 id="product-editor" className="mb-3 text-lg font-semibold">{editingId ? "Edit product" : "Add product"}</h2>
            <form onSubmit={addProduct} className="card-surface space-y-3 p-5">
              <fieldset disabled={busy || importing} className="space-y-3">
                <legend className="sr-only">Product details</legend>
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
              <select
                className="input-field appearance-none"
                aria-label="Aisle"
                value={aisle}
                onChange={(e) => setAisle(e.target.value)}
              >
                <option value="" className="bg-background">Aisle (optional) — where customers find it</option>
                {AISLES.map((a) => (
                  <option key={a} value={a} className="bg-background">{a}</option>
                ))}
              </select>
              <textarea
                className="input-field min-h-20"
                aria-label="Description"
                maxLength={MAX_DESCRIPTION}
                placeholder="Description (optional) — size, flavour, what is in it"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={available} onChange={e => setAvailable(e.target.checked)} />Make available to customers</label>
              {editingId ? <div className="space-y-2 rounded-xl border border-foreground/10 p-3">
                <label className="block text-sm" htmlFor="sku-variant">SKU variant (optional, e.g. size or flavour)</label>
                <input id="sku-variant" className="input-field" value={variantLabel} maxLength={80} onChange={event => setVariantLabel(event.target.value)} />
                <label className="block text-sm" htmlFor="sku-stock">Units available for new orders</label>
                <input id="sku-stock" className="input-field" type="number" min={0} max={1000000} step={1} value={stockCount} onChange={event => setStockCount(event.target.value)} aria-describedby="sku-stock-help" />
                <p id="sku-stock-help" className="text-xs text-muted">Exclude units already held by orders. Leave blank for merchant-managed availability; this does not claim a finite count. Each size or flavour uses a separate product and price.</p>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void saveInventory()}>Save stock & variant</Button>
              </div> : <p className="text-xs text-muted">New products start with merchant-managed availability. After saving, choose Edit to record a finite count and a SKU variant.</p>}
              {editingId && <button type="button" className="text-sm underline" onClick={() => { setEditingId(null); setName(""); setPrice(""); setAvailable(false); setDescription(""); setAisle(""); }}>Cancel editing</button>}
              <Button type="submit" disabled={busy || !selectedCategory} className="w-full">
                {editingId ? "Save changes" : "Save product"}
              </Button>
              </fieldset>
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
                      {merchantOrderLabel(d)}
                    </p>
                    <p className="text-[11px] text-muted">
                      {d.fulfillment === "delivery" ? "Delivery" : "Collection"}{d.createdAt ? ` · placed ${placedAgo(d.createdAt)}` : ""} · Ref {d.id.slice(-6).toUpperCase()}
                      {d.fulfillment==="delivery" && d.merchantStatus==="READY" && d.pickupCode && <span className="block">Pickup code: {d.pickupCode}. Share only with your assigned General at handover. <button type="button" disabled={busy} className="underline" onClick={()=>void renewPickup(d.id)}>Refresh pickup code</button></span>}
{d.aiAgentLog?.items?.map((item, i) => <span className="block" key={i}>{item.quantity > 0 ? `${item.quantity} × ` : "Do not pack — "}{item.name}{item.variantLabel ? ` (${item.variantLabel})` : ""}{item.substitutedFrom ? ` — approved replacement for ${item.substitutedFrom}` : ""}{item.omittedQuantity ? ` · ${item.omittedQuantity} omitted with verified refund` : ""}</span>)}
                    </p>
                  </div>
                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    {/* "We are out of the 2l, is 1l alright" — the question that
                        otherwise becomes a refund. */}
                    {d.paymentStatus === "PAID" && <ChatOpenButton bookingId={d.id} kind="CUSTOMER_MERCHANT" label="Message" variant="ghost" />}
                    {d.paymentStatus === "PAID" && d.merchantStatus === "PREPARING" && !["CANCELLED", "COMPLETED"].includes(d.status) && <Button size="sm" disabled={busy} onClick={() => void acceptOrder(d.id, "ready")}>Ready for pickup</Button>}
                    {d.paymentStatus === "PAID" && ["PENDING", "PREPARING"].includes(d.merchantStatus || "") && ["PENDING", "IN_PROGRESS"].includes(d.status) && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setRejectingId(d.id); setRejectionReason(""); }}>Cannot fulfil</Button>}
                    {d.merchantStatus === "REJECTED" && <a className="text-primary underline" href={`/support?bookingId=${encodeURIComponent(d.id)}&category=MERCHANT_ISSUE`}>Refund follow-up</a>}
                    <span className="font-semibold text-primary">
                      {formatZar(d.total)}
                    </span>
                    {waitingForMerchant(d) && (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void acceptOrder(d.id)}
                      >
                        Accept & prepare
                      </Button>
                    )}
                  </div>
                  {d.fulfillment === "collection" && d.status === "ARRIVED" && d.merchantStatus === "READY" && d.paymentStatus === "PAID" && <form className="w-full space-y-2 rounded-xl border border-foreground/10 p-3" onSubmit={event => { event.preventDefault(); void verifyCollection(d.id); }}>
                    <label className="block text-sm" htmlFor={`collection-${d.id}`}>Customer’s six-digit handover code</label>
                    <p className="text-xs text-muted">Ask for the code when the customer receives this order. The code stays on their order screen.</p>
                    <input id={`collection-${d.id}`} className="input-field" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" value={collectionCodes[d.id] || ""} onChange={event => setCollectionCodes(current => ({ ...current, [d.id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))} required disabled={busy} />
                    <Button type="submit" size="sm" disabled={busy || !/^\d{6}$/.test(collectionCodes[d.id] || "")}>Verify collection & finish</Button>
                  </form>}
                  {d.paymentStatus === "PAID" && (
                    <div className="w-full">
                      {["PENDING", "PREPARING"].includes(d.merchantStatus || "") && ["PENDING", "IN_PROGRESS"].includes(d.status) && <MerchantSubstitutionReview bookingId={d.id} products={vendor?.products || []} />}
                      {["PENDING", "PREPARING"].includes(d.merchantStatus || "") && ["PENDING", "IN_PROGRESS"].includes(d.status) && <PartialFulfilmentReview bookingId={d.id} merchant />}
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
                      {p.category}{p.aisle ? ` · ${p.aisle}` : ""} · {p.available ? "Available" : "Hidden"}{p.variantLabel ? ` · ${p.variantLabel}` : ""} · {p.stockRemaining == null ? "Merchant-managed availability" : `${p.stockRemaining} units available for new orders`}
                    </p>
                    {p.priceConfirmed === false && (
                      <p className="text-xs font-medium text-warning">Price not confirmed: Edit, check it and save to confirm it.</p>
                    )}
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
                  <div className="basis-full">
                    <ProductPhoto productId={p.id} imageUrl={p.imageUrl} onChanged={refresh} />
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
