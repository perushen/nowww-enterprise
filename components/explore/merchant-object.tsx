"use client";
import Link from "next/link";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import { MerchantLogo } from "@/components/marketplace/merchant-logo";
import { formatZar } from "@/lib/utils";
import type { ListingKind } from "@/lib/explore/taxonomy";
import type { ExploreMerchant, ExploreProduct } from "@/lib/explore/match";

/**
 * A merchant, presented for what the customer came to do.
 *
 * One object with four emphases rather than four components. A shop leads with
 * what is on its shelf, a service with what it offers, a place with where it is,
 * and urgent help with how to reach it. The frame, the logo and the reason line
 * are the same everywhere so Explore reads as one system.
 *
 * The reason line only ever says something measured or counted. There are no
 * stars, review counts or arrival times, because NOWWW has none of that data.
 */

const ACTION: Record<ListingKind, string> = {
  commerce: "Open store",
  service: "See services",
  location: "View place",
  urgent: "Get help",
};

export function MerchantObject({
  merchant,
  kind,
  reason,
  preview = [],
  onAdd,
  hero = false,
}: {
  merchant: ExploreMerchant;
  kind: ListingKind;
  reason: string;
  preview?: ExploreProduct[];
  onAdd: (product: ExploreProduct, merchant: ExploreMerchant) => void;
  hero?: boolean;
}) {
  const headingId = "merchant-" + merchant.id;
  const shelf = kind === "commerce" || kind === "location";
  return (
    <article className={"merchant-object is-" + kind + (hero ? " is-hero" : "")} aria-labelledby={headingId}>
      <Link href={"/merchants/" + merchant.id} className="merchant-object-head">
        <MerchantLogo name={merchant.businessName} logoUrl={merchant.logoUrl} onDark={merchant.logoOnDark} />
        <div>
          <h3 id={headingId}>{merchant.businessName}</h3>
          <p className="merchant-object-meta">
            <span className="merchant-object-reason">{reason}</span>
            {typeof merchant.distanceKm === "number" && <span>{merchant.distanceKm} km away</span>}
            {merchant.city && <span><MapPin size={11} aria-hidden /> {merchant.city}</span>}
          </p>
        </div>
        <span className="merchant-object-action">{ACTION[kind]}</span>
        <ChevronRight size={20} aria-hidden />
      </Link>

      {shelf && preview.length > 0 && (
        <ul className="merchant-object-preview" aria-label={"From " + merchant.businessName}>
          {preview.map((product) => (
            <li className="preview-item" key={product.id}>
              {product.imageUrl && (
                /* eslint-disable-next-line @next/next/no-img-element -- next/image would proxy and cache the merchant's imagery onto our infrastructure; referencing it leaves it under their control */
                <img src={product.imageUrl} alt="" aria-hidden loading="lazy" className="preview-art" />
              )}
              <strong>{product.name}</strong>
              <span>
                {formatZar(product.price)}
                {product.priceConfirmed === false && <small> indicative</small>}
              </span>
              <button type="button" aria-label={"Add " + product.name + " from " + merchant.businessName + " to basket"} onClick={() => onAdd(product, merchant)}>
                <Plus size={17} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!shelf && preview.length > 0 && (
        <ul className="merchant-object-services">
          {preview.map((product) => (
            <li key={product.id}>
              {product.name}
              <span>from {formatZar(product.price)}</span>
            </li>
          ))}
        </ul>
      )}

      {merchant.proposalOnly && <p className="merchant-object-flag">Proposal storefront for 12 month pilot.</p>}
    </article>
  );
}
