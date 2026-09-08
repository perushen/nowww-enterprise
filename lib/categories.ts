import type { ServiceType } from "@/lib/service-types";
import { isAgeGated } from "@/lib/service-types";

/** Verticals shown as merchant marketplaces (not rides/hotels) */
export const MERCHANT_CATEGORY_TYPES = [
  "LIQUOR",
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
  emptyLead: string;
  ageGated: boolean;
  /** Accent for hero glow / chips */
  accent: string;
  accentSoft: string;
};

const META: Record<
  MerchantCategoryType,
  Omit<CategoryMeta, "type" | "slug" | "ageGated">
> = {
  LIQUOR: {
    title: "Liquor",
    headline: "Licensed bottle stores on nowww",
    description:
      "Wine, spirits, beer and mixers from onboarded merchants. Valid 18+ ID on delivery.",
    emptyLead:
      "No liquor merchants on the network here yet. Be the first licensed store to list.",
    accent: "#fbbf24",
    accentSoft: "rgba(251, 191, 36, 0.14)",
  },
  FASHION: {
    title: "Fashion",
    headline: "Apparel, sneakers and style",
    description:
      "Local fashion merchants on nowww - request same-day where available.",
    emptyLead:
      "No fashion merchants listed yet. Boutiques and brands can list their catalogue.",
    accent: "#e879f9",
    accentSoft: "rgba(232, 121, 249, 0.12)",
  },
  BEAUTY: {
    title: "Beauty",
    headline: "Skincare, makeup and fragrance",
    description: "Beauty merchants restocking to your door.",
    emptyLead:
      "No beauty merchants listed yet. List your salon or beauty retail store.",
    accent: "#fb7185",
    accentSoft: "rgba(251, 113, 133, 0.12)",
  },
  PHARMACY: {
    title: "Pharmacy",
    headline: "Scripts, OTC and wellness",
    description: "Licensed pharmacy partners on nowww.",
    emptyLead: "No pharmacies listed yet. Join as a licensed partner.",
    accent: "#38bdf8",
    accentSoft: "rgba(56, 189, 248, 0.12)",
  },
  GROCERY: {
    title: "Food & groceries",
    headline: "Meals and essentials",
    description: "Grocers and meal merchants on the network.",
    emptyLead: "No food merchants listed yet. List your store or kitchen.",
    accent: "#00ff9f",
    accentSoft: "rgba(0, 255, 159, 0.12)",
  },
  DELIVERY: {
    title: "Parcels & retail",
    headline: "General delivery partners",
    description: "Parcel and general retail merchants.",
    emptyLead: "No delivery merchants listed yet. List your business.",
    accent: "#a1a1aa",
    accentSoft: "rgba(161, 161, 170, 0.12)",
  },
};

export function isMerchantCategory(
  value: string,
): value is MerchantCategoryType {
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

/** Switcher chips - full merchant verticals as on nowww.co.za */
export const CATEGORY_NAV = [
  "GROCERY",
  "LIQUOR",
  "FASHION",
  "BEAUTY",
  "PHARMACY",
  "DELIVERY",
] as const;

/**
 * Regulated verticals kept on their own surface (/licensed) rather than mixed
 * into the general storefront: licence-holding merchants only, and liquor +
 * cannabis additionally require an 18+ ID check on delivery.
 */
export const RESTRICTED_CATEGORY_NAV = [
  "LIQUOR",
  "PHARMACY",
] as const;

/** Everything a shopper sees by default. */
export const GENERAL_CATEGORY_NAV = [
  "GROCERY",
  "FASHION",
  "BEAUTY",
  "DELIVERY",
] as const;

export function isRestrictedCategory(value: string): boolean {
  return (RESTRICTED_CATEGORY_NAV as readonly string[]).includes(
    value.toUpperCase(),
  );
}
