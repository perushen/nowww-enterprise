"use client";

import pilot from "@/components/site/pilot-visuals.module.css";
import { isPilotDiscoveryMerchant, NOT_IN_PILOT } from "@/lib/pilot-discovery-scope";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Flame, Package, Plus } from "lucide-react";
import { formatZar } from "@/lib/utils";
import { PILOT_PROPOSAL_TAG } from "@/lib/pilot-proposal";
import type { ExploreMerchant, ExploreProduct } from "@/lib/explore/match";
import styles from "./merchant-objects.module.css";

/** Keep merchant photography intact and reserve a stable frame when it is absent or unavailable. */
export function OfferingArt({ product, compact = false }: { product: ExploreProduct; compact?: boolean }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const showImage = Boolean(product.imageUrl && product.imageUrl !== failedSource);
  return (
    <span className={styles.art + (compact ? " " + styles.compactArt : "")} aria-hidden="true">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- merchant-owned catalogue imagery can change independently of deployment
        <img src={product.imageUrl!} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSource(product.imageUrl!)} />
      ) : (
        <span className={styles.artFallback}>
          <Package size={compact ? 23 : 30} strokeWidth={1.35} />
          {!compact && <span>Image unavailable</span>}
        </span>
      )}
      {product.servedHot && !compact && <span className={styles.hotBadge}><Flame size={12} /> Served hot</span>}
    </span>
  );
}

/** The seller stays visible: the same product at another merchant is a separate purchase. */
export function ProductObject({ product, merchant, onAdd }: { product: ExploreProduct; merchant: ExploreMerchant; onAdd: () => void }) {
  const demo = merchant.proposalOnly === true;
  return (
    <li className={styles.product + " " + pilot.muted}>
      <OfferingArt product={product} compact />
      <div className={styles.productBody}>
        <strong>{product.name}</strong><small className={pilot.note}>{isPilotDiscoveryMerchant(merchant.id) ? "Rehearsal item not yet confirmed" : NOT_IN_PILOT}</small>
        <Link href={"/merchants/" + encodeURIComponent(merchant.id)}>{merchant.businessName}</Link>
        <span className={styles.productDetail}>
          {demo ? PILOT_PROPOSAL_TAG : product.servedHot ? "Served hot" : product.aisle || "Listed by merchant"}
          {!demo && typeof merchant.distanceKm === "number" && " · " + merchant.distanceKm + " km away"}
        </span>
      </div>
      <span className={styles.price}>
        {formatZar(product.price)}
        {(product.priceConfirmed === false || demo) && <small>Indicative price</small>}
      </span>
      {demo ? (
        <Link className={styles.add} href={"/merchants/" + encodeURIComponent(merchant.id)} aria-label={"View " + product.name + " in " + merchant.businessName + " pilot proposal"}><ArrowUpRight size={19} aria-hidden="true" /></Link>
      ) : (
        <button type="button" className={styles.add} aria-label={"Add " + product.name + " from " + merchant.businessName + " to basket"} onClick={onAdd}>
          <Plus size={19} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
