/** Client-safe service type helpers (no Prisma / Node deps) */

export type ServiceType =
  | "DELIVERY"
  | "RIDE"
  | "GROCERY"
  | "HOTEL"
  | "FLIGHT"
  | "PHARMACY"
  | "LIQUOR"
  | "CANNABIS"
  | "FASHION"
  | "BEAUTY"
  | "OTHER";

export const SERVICE_TYPES: ServiceType[] = [
  "DELIVERY",
  "RIDE",
  "GROCERY",
  "HOTEL",
  "FLIGHT",
  "PHARMACY",
  "LIQUOR",
  "CANNABIS",
  "FASHION",
  "BEAUTY",
  "OTHER",
];

/** 18+ age-gated categories (ID check at delivery) */
export const AGE_GATED_SERVICES: ServiceType[] = ["LIQUOR", "CANNABIS"];

/**
 * Services that need a licence or an age check: an approved store that adds
 * one goes back to an operator before it can sell them (owner decision).
 */
export const REGULATED_SERVICES: ServiceType[] = ["LIQUOR", "CANNABIS", "PHARMACY"];

export function isAgeGated(type: string): boolean {
  return AGE_GATED_SERVICES.includes(type as ServiceType);
}

export function isServiceType(value: string): value is ServiceType {
  return SERVICE_TYPES.includes(value as ServiceType);
}
