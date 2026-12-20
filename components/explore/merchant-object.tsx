"use client";

import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryMerchant, NOT_IN_PILOT, PILOT_GROCERY_NOTE } from "@/lib/pilot-discovery-scope";
import { useId, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, MapPin, Plus, Store, Truck, Wrench, Info } from "lucide-react";
import { MerchantLogo } from "@/components/marketplace/merchant-logo";
import { OfferingArt } from "@/components/explore/product-object";
import { formatZar } from "@/lib/utils";
import { PILOT_PROPOSAL } from "@/lib/pilot-proposal";
import type { ListingKind } from "@/lib/explore/taxonomy";
import type { ExploreMerchant, ExploreProduct } from "@/lib/explore/match";
import styles from "./merchant-objects.module.css";

const PRESENTATION = {
  commerce: { label: "From the shelf", action: "Explore store", icon: Store },
  service: { label: "Services listed", action: "Explore services", icon: Wrench },
  location: { label: "At this place", action: "Explore place", icon: MapPin },
  urgent: { label: "Help & assistance", action: "View provider", icon: Info },
} satisfies Record<ListingKind, { label: string; action: string; icon: typeof Store }>;

/** Only claims supplied by the merchant data are displayed; distance alone is not coverage. */
export function MerchantObject({ merchant, kind, reason, preview = [], onAdd, hero = false }: {
  merchant: ExploreMerchant;
  kind: ListingKind;
  reason: string;
  preview?: ExploreProduct[];
  onAdd: (product: ExploreProduct, merchant: ExploreMerchant) => void;
  hero?: boolean;
}) {
  const headingId = useId();
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const { label, action, icon: KindIcon } = PRESENTATION[kind];
  const href = "/merchants/" + encodeURIComponent(merchant.id);
  const shelf = kind === "commerce" || kind === "location";
  const demo = merchant.proposalOnly === true;
  const inScope = isPilotDiscoveryMerchant(merchant.id);
  const trueReason = reason === "Delivers to you" && merchant.deliversToYou !== true ? merchant.productCount + " items listed" : reason;
  const offerings = preview.slice(0, 6);
  const services = [...new Set(merchant.services)].filter(Boolean).slice(0, 3);

  return (
    <article className={styles.merchant + (hero ? " " + styles.hero : "") + (kind === "urgent" ? " " + styles.urgent : "") + (inScope ? "" : " " + pilot.muted)} aria-labelledby={headingId} data-kind={kind}>
      <div className={styles.topline}>
        <span className={styles.reason}><KindIcon size={13} aria-hidden="true" />{trueReason}</span>
        <small className={pilot.note}>{inScope ? PILOT_GROCERY_NOTE : NOT_IN_PILOT}</small>{demo && <span className={styles.demoBadge}>{PILOT_PROPOSAL}</span>}
      </div>
      <Link href={href} className={styles.merchantHead}>
        <span className={styles.identity} onErrorCapture={() => setFailedLogo(merchant.logoUrl ?? null)}>
          <MerchantLogo name={merchant.businessName} logoUrl={merchant.logoUrl === failedLogo ? null : merchant.logoUrl} onDark={merchant.logoOnDark} size="lg" />
        </span>
        <div className={styles.merchantTitle}>
          <h3 id={headingId}>{merchant.businessName}</h3>
          <span className={styles.location}>
            {merchant.city && <span><MapPin size={12} aria-hidden="true" />{merchant.city}</span>}
            {typeof merchant.distanceKm === "number" && <span>About {merchant.distanceKm} km away</span>}
            {!merchant.city && typeof merchant.distanceKm !== "number" && <span>Location not listed</span>}
          </span>
        </div>
        <ArrowUpRight size={21} className={styles.headArrow} aria-hidden="true" />
      </Link>

      <div className={styles.capabilities}>
        {demo ? <span><Info size={13} aria-hidden="true" />Indicative prices · not yet confirmed by the merchant</span>
          : kind === "commerce" && merchant.deliversToYou === true ? <span><Truck size={13} aria-hidden="true" />Estimated delivery coverage</span>
          : kind === "commerce" && merchant.deliversToYou === false ? <span><Info size={13} aria-hidden="true" />Beyond estimated delivery range</span>
          : kind === "location" ? <span><MapPin size={13} aria-hidden="true" />Check opening hours with the merchant</span>
          : kind === "service" || kind === "urgent" ? <span><Info size={13} aria-hidden="true" />Availability must be confirmed</span>
          : <span><Info size={13} aria-hidden="true" />Delivery coverage not confirmed</span>}
        {!demo && services.length > 0 && <span className={styles.servicesSummary}>{services.map((service) => service.replace(/_/g, " ").toLowerCase()).join(" · ")}</span>}
      </div>

      {shelf && offerings.length > 0 && (
        <div className={styles.shelf}>
          <div className={styles.shelfHeading}><span>{label}</span><Link href={href}>View all <ChevronRight size={13} aria-hidden="true" /></Link></div>
          <ul className={styles.previews} aria-label={"Offerings from " + merchant.businessName}>
            {offerings.map((product) => (
              <li className={styles.preview + " " + pilot.muted} key={product.id}>
                <OfferingArt product={product} />
                <strong>{product.name}</strong>
                <small className={pilot.note}>{inScope ? "Rehearsal item not yet confirmed" : NOT_IN_PILOT}</small>
                <div className={styles.previewBottom}>
                  <span className={styles.price}>{formatZar(product.price)}{(product.priceConfirmed === false || demo) && <small>Indicative</small>}</span>
                  {demo ? <Link className={styles.add} href={href} aria-label={"View " + product.name + " in " + merchant.businessName + " pilot proposal"}><ArrowUpRight size={18} aria-hidden="true" /></Link>
                    : <button type="button" className={styles.add} aria-label={"Add " + product.name + " from " + merchant.businessName + " to basket"} onClick={() => onAdd(product, merchant)}><Plus size={18} aria-hidden="true" /></button>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!shelf && offerings.length > 0 && (
        <ul className={styles.serviceList} aria-label={label + " by " + merchant.businessName}>
          {offerings.map((product) => (
            <li key={product.id}><Link href={href}><span><strong>{product.name}</strong>{product.description && <small>{product.description}</small>}</span><span className={styles.price}>{formatZar(product.price)}{(product.priceConfirmed === false || demo) && <small>Indicative</small>}</span><ChevronRight size={15} aria-hidden="true" /></Link></li>
          ))}
        </ul>
      )}
      <div className={styles.footer}>
        <span>{demo ? "Merchant activation pending" : kind === "urgent" ? "No immediate response is guaranteed" : offerings.length === 0 ? "Explore the merchant’s details" : "Listed offerings · Check availability"}</span>
        <Link href={href}>{demo ? "View proposal" : action}<ChevronRight size={15} aria-hidden="true" /></Link>
      </div>
    </article>
  );
}
