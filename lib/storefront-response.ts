
export type StorefrontProduct = {
  id: string;
  name: string;
  price: number;
  category: string;
  aisle?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  servedHot?: boolean;
  priceConfirmed?: boolean;
};
export type StorefrontMerchant = {
  id: string;
  businessName: string;
  city?: string | null;
  services: string[];
  products: StorefrontProduct[];
  productCount: number;
  proposalOnly?: boolean;
  featured?: boolean;
  logoUrl?: string | null;
  logoOnDark?: boolean;
};

type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => Boolean(value && typeof value === "object" && !Array.isArray(value));
const label = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const identifier = (value: unknown): value is string => label(value) && value === value.trim();
const optionalText = (value: unknown) => value == null || typeof value === "string";
const optionalFlag = (value: unknown) => value === undefined || typeof value === "boolean";

// Transport uses rand; keep the catalogue display aligned with its cent ledger.
function isDisplayPrice(value: unknown): boolean {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100_000) return false;
  const cents = value * 100;
  return Math.abs(cents - Math.round(cents)) <= 0.000001;
}

function isProduct(value: unknown): value is StorefrontProduct {
  return record(value) && identifier(value.id) && label(value.name) && label(value.category)
    && isDisplayPrice(value.price)
    && optionalText(value.aisle) && optionalText(value.description) && optionalText(value.imageUrl)
    && optionalFlag(value.servedHot) && optionalFlag(value.priceConfirmed);
}

function isMerchant(value: Row): value is Row & StorefrontMerchant {
  return identifier(value.id) && label(value.businessName) && optionalText(value.city) && optionalText(value.logoUrl)
    && optionalFlag(value.proposalOnly) && optionalFlag(value.logoOnDark) && optionalFlag(value.featured)
    && Array.isArray(value.services) && value.services.every((item: unknown) => typeof item === "string")
    && typeof value.productCount === "number" && Number.isSafeInteger(value.productCount) && value.productCount >= 0
    && Array.isArray(value.products) && value.products.length <= value.productCount && value.products.every(isProduct)
    && new Set(value.products.map(product => product.id)).size === value.products.length;
}

/** Never display competing prices for the same pack or silently discard an invalid shelf row. */
export function readStorefrontMerchant(input: unknown, merchantId: string): StorefrontMerchant | null {
  if (!record(input) || !Array.isArray(input.merchants)) throw new Error("Invalid storefront response");
  const rows: unknown[] = input.merchants;
  if (!rows.every((row): row is Row => record(row) && identifier(row.id))) throw new Error("Invalid storefront response");
  const matching = rows.filter(row => row.id === merchantId);
  if (matching.length === 0) return null;
  if (matching.length !== 1 || !isMerchant(matching[0])) throw new Error("Invalid storefront response");
  return matching[0];
}
