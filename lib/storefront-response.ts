
export type StorefrontProduct = {
  id: string;
  name: string;
  price: number;
  category: string;
  aisle?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  servedHot?: boolean;
  priceConfirmed: boolean;
};
export type StorefrontMerchant = {
  id: string;
  businessName: string;
  city?: string | null;
  services: string[];
  products: StorefrontProduct[];
  productCount: number;
  proposalOnly: boolean;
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
    && optionalFlag(value.servedHot) && typeof value.priceConfirmed === "boolean";
}

function isMerchant(value: Row): value is Row & StorefrontMerchant {
  return identifier(value.id) && label(value.businessName) && optionalText(value.city) && optionalText(value.logoUrl)
    && typeof value.proposalOnly === "boolean" && optionalFlag(value.logoOnDark) && optionalFlag(value.featured)
    && Array.isArray(value.services) && value.services.every((item: unknown) => typeof item === "string")
    && typeof value.productCount === "number" && Number.isSafeInteger(value.productCount) && value.productCount >= 0
    && Array.isArray(value.products) && value.products.length <= value.productCount && (value.productCount === 0 || value.products.length > 0) && value.products.every(isProduct)
    && new Set(value.products.map(product => product.id)).size === value.products.length;
}

/** Never display competing prices for the same pack or silently discard an invalid shelf row. */
export function readStorefrontMerchant(input: unknown, merchantId: string): StorefrontMerchant | null {
  if (!record(input) || !Array.isArray(input.merchants) ||
      input.count !== input.merchants.length || input.merchants.length > 1) {
    throw new Error("Invalid storefront response");
  }
  if (input.merchants.length === 0) return null;
  const row: unknown = input.merchants[0];
  if (!record(row) || row.id !== merchantId || !isMerchant(row)) throw new Error("Invalid storefront response");
  return row;
}

/** Only a complete direct catalogue response can replace the current shelf. */
export async function readStorefrontReceipt(response: Response, expectedUrl: string, merchantId: string) {
  const mediaType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (response.status !== 200 || response.redirected || response.url !== expectedUrl || mediaType !== "application/json") {
    throw new Error("Catalogue unavailable");
  }
  return readStorefrontMerchant(await response.json(), merchantId);
}

/** UI eligibility only. Server quote and confirmation remain authoritative. */
export function storefrontCanAdd(merchant: StorefrontMerchant | null, product: StorefrontProduct): boolean {
  return Boolean(merchant && merchant.proposalOnly === false && product.priceConfirmed === true &&
    product.price >= 0.5 && isDisplayPrice(product.price) &&
    merchant.products.some(row => row.id === product.id && row.name === product.name &&
      row.category === product.category && row.price === product.price && row.priceConfirmed === true));
}
