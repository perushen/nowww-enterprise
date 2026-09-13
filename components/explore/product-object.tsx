"use client";
import { Plus } from "lucide-react";
import { formatZar } from "@/lib/utils";
import type { ExploreMerchant, ExploreProduct } from "@/lib/explore/match";

/**
 * A product found across stores: what it is, who sells it, what it costs, and
 * one press to add it. The merchant is always named, because the same milk at
 * two shops is two different purchases.
 */
export function ProductObject({ product, merchant, onAdd }: { product: ExploreProduct; merchant: ExploreMerchant; onAdd: () => void }) {
  return (
    <li className="product-object">
      <span className="product-object-art" aria-hidden>
        {product.imageUrl
          /* eslint-disable-next-line @next/next/no-img-element -- next/image would proxy and cache the merchant's imagery onto our infrastructure; referencing it leaves it under their control */
          ? <img src={product.imageUrl} alt="" loading="lazy" />
          : product.name.trim().charAt(0).toUpperCase()}
      </span>
      <div className="product-object-body">
        <strong>{product.name}</strong>
        <span>
          {merchant.businessName}
          {typeof merchant.distanceKm === "number" && " · " + merchant.distanceKm + " km"}
          {product.servedHot && " · Served hot"}
        </span>
      </div>
      <span className="product-object-price">
        {formatZar(product.price)}
        {product.priceConfirmed === false && <small>indicative</small>}
      </span>
      <button type="button" className="product-object-add" aria-label={"Add " + product.name + " from " + merchant.businessName + " to basket"} onClick={onAdd}>
        <Plus size={18} aria-hidden />
      </button>
    </li>
  );
}
