import { isServiceType, type ServiceType } from "@/lib/service-types";

export const MERCHANT_CATEGORIES = { Food: "GROCERY", Grocery: "GROCERY", Beauty: "BEAUTY", Fashion: "FASHION" } as const;
export type MerchantProductInput = { name?: string; price?: number; category?: string; available?: boolean };
export function validateProduct(value: unknown, services: string[], partial = false): MerchantProductInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid product");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(k => !["id", "name", "price", "category", "available"].includes(k))) throw Error("Only product details can be changed");
  const result: MerchantProductInput = {};
  if (!partial || "name" in body) {
    if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.trim().length > 160) throw Error("Product name must contain 2–160 characters");
    result.name = body.name.trim();
  }
  if (!partial || "price" in body) {
    const price = body.price;
    if (typeof price !== "number" || !Number.isFinite(price) || price < 0.5 || price > 100000 || Math.abs(price * 100 - Math.round(price * 100)) > 0.000001) throw Error("Use a price from R0.50 to R100,000 with at most two decimals");
    result.price = Math.round(price * 100) / 100;
  }
  if (!partial || "category" in body) {
    const category = Object.keys(MERCHANT_CATEGORIES).find(c => c.toLowerCase() === String(body.category).trim().toLowerCase());
    if (!category || !services.includes(MERCHANT_CATEGORIES[category as keyof typeof MERCHANT_CATEGORIES])) throw Error("Choose a supported category enabled for your store");
    result.category = category;
  }
  if ("available" in body && typeof body.available !== "boolean") throw Error("Availability must be true or false");
  if ("available" in body) result.available = body.available as boolean;
  else if (!partial) result.available = false;
  if (!Object.keys(result).length) throw Error("No product changes supplied");
  return result;
}
export function validateMerchantProfile(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid store details");
  const body = value as Record<string, unknown>;
  if (!Object.keys(body).length || Object.keys(body).some(k => !["businessName", "services", "pickup"].includes(k))) throw Error("Only store name, services and pickup can be changed");
  const result: { businessName?: string; services?: ServiceType[]; pickup?: {address: string; lat: number; lng: number} } = {};
  if ("businessName" in body) {
    if (typeof body.businessName !== "string" || body.businessName.trim().length < 2 || body.businessName.trim().length > 160) throw Error("Store name must contain 2–160 characters");
    result.businessName = body.businessName.trim();
  }
  if ("services" in body) {
    if (!Array.isArray(body.services) || !body.services.length || body.services.length > 10 || body.services.some(s => typeof s !== "string" || !isServiceType(s))) throw Error("Choose valid store services");
    result.services = [...new Set(body.services)] as ServiceType[];
  }
  if ("pickup" in body) {
    const p = body.pickup as Record<string, unknown> | null;
    if (!p || typeof p.address !== "string" || p.address.trim().length < 3 || p.address.length > 300 || typeof p.lat !== "number" || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 || typeof p.lng !== "number" || !Number.isFinite(p.lng) || Math.abs(p.lng) > 180) throw Error("Select a valid store pickup address");
    result.pickup = { address: p.address.trim(), lat: p.lat, lng: p.lng };
  }
  return result;
}
