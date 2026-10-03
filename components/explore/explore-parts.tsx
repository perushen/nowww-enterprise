"use client";
import { useState } from "react";
import { MapPin, Phone, RefreshCw, Siren, Store } from "lucide-react";
import { NoahMark } from "@/components/site/noah-mark";
import { DeliveryLocation } from "@/components/marketplace/catalogue";
import { safetyResponse, SAFETY_DISCLAIMER, type SafetyAction } from "@/lib/safety";
import { useSession } from "@/lib/store";
import { PILOT_PROPOSAL_NO_ORDERS } from "@/lib/pilot-proposal";
import type { ExploreMerchant, ExploreProduct } from "@/lib/explore/match";
import type { ExploreData } from "@/components/explore/use-explore-data";

export function categoryHref(categoryId: string, subcategoryId?: string | null) {
  return "/explore/" + categoryId + (subcategoryId ? "?sub=" + subcategoryId : "");
}

export function scrollBehavior(): ScrollBehavior {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

export function useAddToBasket() {
  const addToCart = useSession((s) => s.addToCart);
  const [announcement, setAnnouncement] = useState("");
  function add(product: ExploreProduct, merchant: ExploreMerchant) {
    if (merchant.proposalOnly) {
      const message = PILOT_PROPOSAL_NO_ORDERS;
      useSession.setState({ cartNotice: message });
      setAnnouncement(message);
      return;
    }
    const result = addToCart({ id: product.id, name: product.name, price: product.price, vendor: merchant.businessName, vendorId: merchant.id, category: product.category });
    setAnnouncement(result.ok ? product.name + " added to your basket" : result.message);
  }
  return { add, announcement };
}

/** Where listings are for, with a way to change it. */
export function PlaceLine({ data }: { data: ExploreData }) {
  if (!data.hydrated) return null;
  if (data.needsPlace || data.changing) return <p className="explore-place"><MapPin size={15} aria-hidden /><button type="button" onClick={() => document.getElementById("explore-location")?.scrollIntoView({ block: "center", behavior: scrollBehavior() })}>Set your location</button></p>;
  return data.browseAll ? (
    <p className="explore-place">
      <MapPin size={15} aria-hidden />
      <span>Browsing all listed businesses.</span>
      <button type="button" onClick={data.nearMe}>Stores near me</button>
    </p>
  ) : (
    <p className="explore-place">
      <MapPin size={15} aria-hidden />
      <span>Exploring near <strong>{data.place?.label}</strong></span>
      <button type="button" onClick={() => data.setChanging(true)}>Change</button>
    </p>
  );
}

export function PlacePrompt({ data }: { data: ExploreData }) {
  return (
    <div id="explore-location"><DeliveryLocation
      place={data.place}
      onPick={data.pick}
      onBrowseAll={data.changing ? undefined : data.browseEverything}
      onCancel={data.changing ? () => data.setChanging(false) : undefined}
    /></div>
  );
}

export function LoadState({ data, label = "Finding what’s near you…" }: { data: ExploreData; label?: string }) {
  if (data.error) {
    return (
      <div className="empty-panel" role="alert">
        <Store size={34} aria-hidden />
        <h2>A moment, please.</h2>
        <p>{data.error}</p>
        <button type="button" className="action-secondary" onClick={data.retry}><RefreshCw size={15} aria-hidden /> Try again</button>
      </div>
    );
  }
  return (
    <div className="explore-loading" role="status" aria-busy="true">
      <span>{label}</span><div className="explore-skeletons" aria-hidden="true">{[0, 1, 2].map((n) => <div key={n}><i /><b /><em /></div>)}</div>
    </div>
  );
}

export function AskNoahRow({ title, detail, onAsk, disabled }: { title: string; detail: string; onAsk: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="ask-noah-row" onClick={onAsk} disabled={disabled}>
      <span className="noah-symbol" aria-hidden><NoahMark size={18} strokeWidth={1.5} /></span>
      <span>{title}<small>{detail}</small></span>
    </button>
  );
}

/**
 * The official services, kept visibly apart from anything commercial.
 *
 * Free numbers answered by the services themselves, with a red rule and their
 * own heading, so nobody mistakes a private security company or a tow operator
 * for the police or an ambulance. NOWWW cannot send any of them, and says so.
 */
export function OfficialHelp() {
  const calls = safetyResponse("emergency").actions.filter((a): a is Extract<SafetyAction, { kind: "call" }> => a.kind === "call");
  return (
    <section className="official-help" aria-labelledby="official-help-title">
      <h2 id="official-help-title"><Siren size={18} aria-hidden /> Official emergency services</h2>
      <p>Free, and answered by the services themselves. {SAFETY_DISCLAIMER}</p>
      <div className="safety-actions">
        {calls.map((call) => (
          <a key={call.number} className="safety-action" href={"tel:" + call.number}>
            <Phone size={20} aria-hidden />
            <span>
              <b>{call.label}</b>
              <small>{call.number} · {call.detail}</small>
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}
