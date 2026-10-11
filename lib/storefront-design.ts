import { aisleOf } from "./aisles";
import { filterStorefrontProducts } from "./storefront-search";
export type StorefrontSort = "store" | "price-low" | "price-high" | "name";
type Product = { name: string; price: number; aisle?: string | null; description?: string | null; imageUrl?: string | null };
export function storefrontSelection<T extends Product>(products: T[], query: string, aisle: string, sort: StorefrontSort) {
  const selected = filterStorefrontProducts(products, query).filter((p) => aisle === "All" || aisleOf(p.aisle) === aisle);
  if (sort === "price-low") selected.sort((a, b) => a.price - b.price);
  if (sort === "price-high") selected.sort((a, b) => b.price - a.price);
  if (sort === "name") selected.sort((a, b) => a.name.localeCompare(b.name));
  return selected;
}
export function productDetail(description?: string | null) {
  if (!description) return null;
  return description.replace(/(?:Demonstration selection\. )?Price and stock await merchant confirmation\.\s*$/, "").trim() || null;
}
export function storefrontBrowseOrder<T extends Product>(products: T[], merchantId: string, proposalOnly = false) {
  if (!proposalOnly) return products;
  const preferred = merchantId === "vendor_foodlovers_proposal" ? ["Nagiah's Mutton Chops 1kg", "Brown Onions 2kg", "Potatoes 2kg", "Red Onions 1kg"] : merchantId === "vendor_freshstop_umkomaas" ? ["Full Chicken", "Snowballs 2 pack", "Full Cream Milk 2L", "Potatoes 2kg"] : [];
  const rank = (p: Product) => { const i = preferred.indexOf(p.name); return i >= 0 ? i : storefrontImage(p, proposalOnly) ? preferred.length : preferred.length + 1; };
  return [...products].sort((a,b) => rank(a) - rank(b));
}
export function storefrontImage(product: Product, proposalOnly = false): { src: string; illustration: boolean } | null {
  if (product.imageUrl && !/^\/logos\//.test(product.imageUrl)) return { src: product.imageUrl, illustration: false };
  if (!proposalOnly) return null;
  const name = product.name.trim().toLowerCase();
  const file = name.includes("mutton chops") ? "mutton-chops" : /^(?:full chicken|(?:full|whole) (?:cooked|roast) chicken)$/.test(name) ? "roast-chicken" : /^brown onions/.test(name) ? "brown-onions" : /^red onions/.test(name) ? "red-onions" : /^potatoes/.test(name) ? "potatoes" : /^snowballs?/.test(name) ? "snowballs" : /^full cream milk/.test(name) ? "milk" : null;
  return file ? { src: `/images/storefront/${file}.webp`, illustration: true } : null;
}
