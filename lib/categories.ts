import type { ServiceType } from "@/lib/service-types";
import { isAgeGated } from "@/lib/service-types";

/** Verticals shown as merchant marketplaces (not rides/hotels) */
export const MERCHANT_CATEGORY_TYPES = [
  "LIQUOR",
  "CANNABIS",
  "FASHION",
  "BEAUTY",
  "PHARMACY",
  "GROCERY",
  "DELIVERY",
] as const;

export type MerchantCategoryType = (typeof MERCHANT_CATEGORY_TYPES)[number];

export type CategoryMeta = {
  type: MerchantCategoryType;
  slug: string;
  title: string;
  headline: string;
  description: string;
  ageGated: boolean;
  emptyLead: string;
};

const META: Record<MerchantCategoryType, Omit<CategoryMeta, "type" | "slug" | "ageGated">> = {
  LIQUOR: {
    title: "Liquor",
    headline: "Licensed bottle stores near you",
    description:
      "Wine, spirits, beer and mixers from onboarded merchants. 18+ ID required on delivery.",
    emptyLead:
      "No liquor merchants on the network in this area yet. Be the first licensed store to list.",
  },
  CANNABIS: {
    title: "Cannabis",
    headline: "Licensed cannabis partners",
    description:
      "Discrete delivery from verified partners. 18+ ID check on every order.",
    emptyLead:
      "No cannabis merchants listed yet. Licensed operators can join the network now.",
  },
  FASHION: {
    title: "Fashion",
    headline: "Apparel, sneakers and style",
    description:
      "Local fashion merchants on nowww - same-day where available.",
    emptyLead:
      "No fashion merchants listed yet. Boutiques and brands can list their catalogue.",
  },
  BEAUTY: {
    title: "Beauty",
    headline: "Skincare, makeup and fragrance",
    description: "Beauty merchants restocking to your door.",
    emptyLead: "No beauty merchants listed yet. List your salon or beauty retail store.",
  },
  PHARMACY: {
    title: "Pharmacy",
    headline: "Scripts, OTC and wellness",
    description: "Licensed pharmacy partners on nowww.",
    emptyLead: "No pharmacies listed yet. Join as a licensed partner.",
  },
  GROCERY: {
    title: "Food & groceries",
    headline: "Meals and essentials",
    description: "Grocers and meal merchants on the network.",
    emptyLead: "No food merchants listed yet. List your store or kitchen.",
  },
  DELIVERY: {
    title: "Parcels & retail",
    headline: "General delivery partners",
    description: "Parcel and general retail merchants.",
    emptyLead: "No delivery merchants listed yet. List your business.",
  },
};

export function isMerchantCategory(value: string): value is MerchantCategoryType {
  return (MERCHANT_CATEGORY_TYPES as readonly string[]).includes(
    value.toUpperCase(),
  );
}

export function getCategoryMeta(type: string): CategoryMeta | null {
  const key = type.toUpperCase();
  if (!isMerchantCategory(key)) return null;
  const m = META[key];
  return {
    type: key,
    slug: key.toLowerCase(),
    ageGated: isAgeGated(key),
    ...m,
  };
}

export function categoryPath(type: ServiceType | string) {
  return `/category/${String(type).toLowerCase()}`;
}
