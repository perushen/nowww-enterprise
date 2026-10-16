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
// Keep the opening shelf stable when new illustration assets are added.
const openingShelves: Record<string, readonly string[]> = {
  "vendor_foodlovers_proposal": [
    "Nagiah's Mutton Chops 1kg",
    "Brown Onions 2kg",
    "Potatoes 2kg",
    "Red Onions 1kg",
    "Full Cream Milk 1L",
    "Full Cream Milk 2L",
    "Potatoes 7kg Pocket",
    "Snowballs 2 pack",
    "100% Orange Juice 2L",
    "Almond Milk 1L",
    "Aluminium Foil 10m",
    "Amasi 2L",
    "Apple Juice 1L",
    "Apricot Chutney 470g",
    "Apricot Jam 450g",
    "Aubergines 500g",
    "Avocados 4 pack",
    "BBQ Sauce 500ml",
    "Baby Marrows 500g",
    "Baby Spinach 200g",
    "Baked Beans 410g",
    "Bananas 1kg",
    "Basmati Rice 1kg",
    "Basmati Rice 2kg"
  ],
  "vendor_freshstop_umkomaas": [
    "Full Chicken",
    "Snowballs 2 pack",
    "Full Cream Milk 2L",
    "Potatoes 2kg",
    "Brown Onions 1kg",
    "Full Cream Milk 1L",
    "1/4 Chicken",
    "2-Piece Tuesday",
    "5 Chicken Strips & Chips",
    "5 Chicken Strips & Spicy Rice",
    "Adhesive Plasters 20 pack",
    "Aluminium Foil 10m",
    "Amasi 2L",
    "Antiseptic Liquid 100ml",
    "Apple Juice 1L",
    "Apples 1kg",
    "Avocados 2 pack",
    "Baked Beans 410g",
    "Bananas 1kg",
    "Bath Soap 100g",
    "Beef Biltong 100g",
    "Beef Burger",
    "Beef Pie",
    "Beef Snack Burger"
  ]
};
const openingIllustrations: Record<string, string> = {
  "1/4 chicken": "quarter-chicken",
  "2-piece tuesday": "two-piece-chicken-chips",
  "5 chicken strips & chips": "chicken-strips-chips",
  "5 chicken strips & spicy rice": "chicken-strips-rice",
  "adhesive plasters 20 pack": "adhesive-plasters",
  "aluminium foil 10m": "aluminium-foil",
  "amasi 2l": "amasi",
  "antiseptic liquid 100ml": "antiseptic-liquid",
  "apple juice 1l": "apple-juice",
  "apples 1kg": "apples",
  "avocados 2 pack": "avocados",
  "baked beans 410g": "baked-beans",
  "bananas 1kg": "bananas",
  "bath soap 100g": "bath-soap",
  "beef biltong 100g": "beef-biltong",
  "beef burger": "beef-burger",
  "beef pie": "beef-pie",
  "beef snack burger": "beef-snack-burger",
  "100% orange juice 2l": "orange-juice",
  "almond milk 1l": "almond-milk",
  "apricot chutney 470g": "apricot-chutney",
  "apricot jam 450g": "apricot-jam",
  "aubergines 500g": "aubergines",
  "avocados 4 pack": "avocados",
  "bbq sauce 500ml": "bbq-sauce",
  "baby marrows 500g": "baby-marrows",
  "baby spinach 200g": "baby-spinach",
  "basmati rice 1kg": "basmati-rice",
  "basmati rice 2kg": "basmati-rice"
};
export function storefrontBrowseOrder<T extends Product>(products: T[], merchantId: string, proposalOnly = false) {
  if (!proposalOnly) return products;
  const preferred = Object.hasOwn(openingShelves, merchantId) ? openingShelves[merchantId] : [];
  const rank = (p: Product) => { const i = preferred.indexOf(p.name); return i >= 0 ? i : preferred.length; };
  return [...products].sort((a,b) => rank(a) - rank(b));
}
export function storefrontImage(product: Product, proposalOnly = false): { src: string; illustration: boolean } | null {
  if (product.imageUrl && !/^\/logos\//.test(product.imageUrl)) return { src: product.imageUrl, illustration: false };
  if (!proposalOnly) return null;
  const name = product.name.trim().toLowerCase();
  const exact = Object.hasOwn(openingIllustrations, name) ? openingIllustrations[name] : null;
  const file = exact ?? (name.includes("mutton chops") ? "mutton-chops" : /^(?:full chicken|(?:full|whole) (?:cooked|roast) chicken)$/.test(name) ? "roast-chicken" : /^brown onions/.test(name) ? "brown-onions" : /^red onions/.test(name) ? "red-onions" : /^potatoes/.test(name) ? "potatoes" : /^snowballs?/.test(name) ? "snowballs" : /^full cream milk/.test(name) ? "milk" : null);
  return file ? { src: `/images/storefront/${file}.webp`, illustration: true } : null;
}
