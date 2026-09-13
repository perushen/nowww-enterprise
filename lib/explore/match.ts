import { isAisle } from "@/lib/aisles";
import { CATEGORIES, categoryById, subcategoryOf, type Category, type Subcategory } from "@/lib/explore/taxonomy";

/**
 * Placing real merchants and products into Explore, and searching across them.
 *
 * Everything is derived from what merchants actually list. A merchant is in a
 * category because its products are; a product answers a search because its own
 * name or description does. Nothing is ranked on a rating, a review count or a
 * delivery time, because none of those exist yet - the reason shown for a
 * merchant is always one that is true.
 */

export type ExploreProduct = {
  id: string;
  name: string;
  price: number;
  category?: string;
  aisle?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  servedHot?: boolean;
  priceConfirmed?: boolean;
};

export type ExploreMerchant = {
  id: string;
  businessName: string;
  services: string[];
  city?: string | null;
  logoUrl?: string | null;
  logoOnDark?: boolean;
  featured?: boolean;
  proposalOnly?: boolean;
  distanceKm?: number | null;
  deliversToYou?: boolean | null;
  productCount: number;
  products: ExploreProduct[];
};

/** Hot, prepared food. A burger is a meal, never a grocery, a butcher's cut or a snack. */
const PREPARED = ["Fast food", "Ready meals"];

function singular(word: string) {
  if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
  return word;
}

const STOP = new Set(["the", "a", "an", "and", "or", "of", "for", "some", "me", "my", "i", "need", "want", "get", "any", "with", "to", "in"]);

/** Words, lower-cased and singular, so "Chips" and "chip" are the same word and "microchips" is not. */
function normalise(text: string) {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function tokens(text: string) {
  return normalise(text).split(/[^a-z0-9]+/).filter(Boolean).map(singular);
}

function queryWords(query: string) {
  return normalise(query).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)).map(singular);
}

/** A phrase appearing as whole words, in order. */
function mentions(hay: string[], phrase: string) {
  const needle = tokens(phrase);
  if (!needle.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((word, j) => hay[i + j] === word)) return true;
  }
  return false;
}

const productTokens = (p: ExploreProduct) => tokens(p.name + " " + (p.description ?? ""));

/** Whether a product's own words may place it in a category, given the aisle its merchant put it in. */
function wordsCount(product: ExploreProduct, category: Category) {
  const aisle = product.aisle ?? "";
  // A product no aisle claims has only its words to go on.
  if (!isAisle(aisle)) return true;
  const allowed: readonly string[] | null = category.keywordAisles ?? (category.aisles.length ? null : []);
  return allowed ? allowed.includes(aisle) : !PREPARED.includes(aisle);
}

export function productInSubcategory(product: ExploreProduct, sub: Subcategory, category: Category) {
  if (sub.aisles?.some((a) => a === product.aisle)) return true;
  if (!wordsCount(product, category)) return false;
  const hay = productTokens(product);
  return sub.keywords.some((k) => mentions(hay, k));
}

export function productInCategory(product: ExploreProduct, category: Category, sub?: Subcategory | null) {
  if (sub) return productInSubcategory(product, sub, category);
  if (category.aisles.some((a) => a === product.aisle)) return true;
  return category.subcategories.some((s) => productInSubcategory(product, s, category));
}

/** Categories a merchant genuinely belongs to, from what it lists and the services it declares. */
export function categoriesForMerchant(merchant: ExploreMerchant): string[] {
  return CATEGORIES.filter(
    (c) =>
      (c.services ?? []).some((s) => merchant.services.includes(s)) ||
      merchant.products.some((p) => productInCategory(p, c)),
  ).map((c) => c.id);
}

export type CategoryResult = {
  merchant: ExploreMerchant;
  /** The merchant's own products that belong here, for the preview. */
  matches: ExploreProduct[];
};

const nearest = (m: ExploreMerchant) =>
  typeof m.distanceKm === "number" && Number.isFinite(m.distanceKm) && m.distanceKm >= 0 ? m.distanceKm : Infinity;

const proposalOrder = (a: ExploreMerchant, b: ExploreMerchant) => Number(Boolean(a.proposalOnly)) - Number(Boolean(b.proposalOnly));

/** Real merchants first, then proposals; within each group featured, nearest and shelf depth. */
export function merchantsInCategory(merchants: ExploreMerchant[], categoryId: string, subcategoryId?: string | null): CategoryResult[] {
  const category = categoryById(categoryId);
  if (!category) return [];
  const sub = subcategoryOf(category, subcategoryId);
  if (subcategoryId && !sub) return [];
  return merchants
    .map((merchant) => ({ merchant, matches: merchant.products.filter((p) => productInCategory(p, category, sub)) }))
    .filter((r) => r.matches.length > 0 || (!sub && (category.services ?? []).some((s) => r.merchant.services.includes(s))))
    .sort(
      (a, b) =>
        proposalOrder(a.merchant, b.merchant) ||
        (b.merchant.featured ? 1 : 0) - (a.merchant.featured ? 1 : 0) ||
        nearest(a.merchant) - nearest(b.merchant) ||
        b.matches.length - a.matches.length,
    );
}

export function countByCategory(merchants: ExploreMerchant[]): Record<string, number> {
  return Object.fromEntries(CATEGORIES.map((c) => [c.id, merchantsInCategory(merchants, c.id).length]));
}

/** The nearest merchant, when there is more than one to be nearest among. */
export function closestOf(merchants: ExploreMerchant[]): string | null {
  const located = merchants.filter((m) => !m.proposalOnly && Number.isFinite(nearest(m)));
  if (located.length < 2) return null;
  return located.reduce((best, m) => (nearest(m) < nearest(best) ? m : best)).id;
}

export type ProductHit = { product: ExploreProduct; merchant: ExploreMerchant; score: number };

/**
 * One search across every merchant's shelf.
 *
 * "milk" finds milk wherever it is stocked, so a shopping journey need not start
 * by choosing a store. A product must match every meaningful word of the query,
 * as the start of a word in its name or its own description, so "chicken
 * burger" does not return every chicken and every burger, "choc" still finds
 * chocolate while someone is typing, and "chips" never finds microchips.
 */
export function searchProducts(merchants: ExploreMerchant[], query: string, limit = 24): ProductHit[] {
  const words = queryWords(query);
  if (!words.length) return [];
  const hits: ProductHit[] = [];
  for (const merchant of merchants) {
    for (const product of merchant.products) {
      const name = tokens(product.name);
      const described = tokens(product.description ?? "");
      let score = 0;
      const all = words.every((word) => {
        const at = name.findIndex((t) => t.startsWith(word));
        if (at >= 0) {
          score += at === 0 ? 3 : 2;
          return true;
        }
        if (described.some((t) => t.startsWith(word))) {
          score += 1;
          return true;
        }
        return false;
      });
      if (all) hits.push({ product, merchant, score });
    }
  }
  return hits
    .sort((a, b) => proposalOrder(a.merchant, b.merchant) || b.score - a.score || nearest(a.merchant) - nearest(b.merchant) || a.product.price - b.product.price)
    .slice(0, limit);
}

/** Merchants whose own name or town answers the query. */
export function merchantsNamed(merchants: ExploreMerchant[], query: string) {
  const words = queryWords(query);
  if (!words.length) return [];
  return merchants.filter((m) => {
    const hay = tokens(m.businessName + " " + (m.city ?? ""));
    return words.every((w) => hay.some((t) => t.startsWith(w)));
  });
}

export type CategoryHit = { categoryId: string; subcategoryId?: string; label: string; icon: string };

/** Where in Explore a query points: "coffee" is Cafés, "tow" is Tow Truck. */
export function categoriesNamed(query: string, limit = 6): CategoryHit[] {
  const words = queryWords(query);
  if (!words.length) return [];
  const matches = (label: string, keywords: string[] = []) => {
    const hay = tokens(label + " " + keywords.join(" "));
    return words.every((w) => hay.some((t) => t.startsWith(w)));
  };
  const hits: CategoryHit[] = [];
  for (const c of CATEGORIES) {
    if (matches(c.label)) hits.push({ categoryId: c.id, label: c.label, icon: c.icon });
    for (const s of c.subcategories) {
      if (matches(s.label, s.keywords)) hits.push({ categoryId: c.id, subcategoryId: s.id, label: s.label + " · " + c.label, icon: s.icon });
    }
  }
  return hits.slice(0, limit);
}

export type Problem = { categoryId: string; subcategoryIds: string[]; label: string };

/**
 * A problem described rather than a category chosen.
 *
 * "My car won't start" does not name Automotive, Battery or Tow Truck; it names
 * a situation. These map the common situations onto the help that answers them.
 */
const PROBLEMS: Array<{ patterns: RegExp[]; problem: Problem }> = [
  {
    patterns: [/car (won'?t|wont|will not) start/, /battery (is )?(dead|flat)/, /flat battery/, /jump ?start/],
    problem: { categoryId: "automotive", subcategoryIds: ["battery", "roadside", "tow", "mechanics"], label: "Car won't start" },
  },
  {
    patterns: [/flat tyre/, /flat tire/, /puncture/],
    problem: { categoryId: "automotive", subcategoryIds: ["tyres", "roadside"], label: "Flat tyre" },
  },
  {
    patterns: [/broke(n)? down/, /breakdown/, /need a tow/, /tow truck/],
    problem: { categoryId: "automotive", subcategoryIds: ["tow", "roadside", "mechanics"], label: "Broken down" },
  },
  {
    patterns: [/\bburst pipe\b/, /\b(water leak|leaking (tap|pipe|roof)|tap (is )?leaking|pipe (is )?leaking)\b/, /\bgeyser\b/, /\bno (hot )?water\b/],
    problem: { categoryId: "services", subcategoryIds: ["plumbing"], label: "Water problem" },
  },
  {
    patterns: [/no power/, /power (is )?out/, /tripped/, /electric(al)? fault/],
    problem: { categoryId: "services", subcategoryIds: ["electrical"], label: "Power problem" },
  },
  {
    patterns: [/\bheadache\b/, /\bflu\b/, /\b(have|got|caught) (a )?cold\b(?!\s+(drink|brew|coffee|beer|water|juice))/, /\bsore throat\b/, /\bpain\b/, /^\s*cold\s*$/],
    problem: { categoryId: "pharmacy", subcategoryIds: ["everyday-health", "cold-flu"], label: "Feeling unwell" },
  },
];

export function problemFor(query: string): Problem | null {
  // Padded so the word-edge patterns also match at the start and end.
  const q = " " + query.toLowerCase().replace(/[’]/g, "'") + " ";
  return PROBLEMS.find((p) => p.patterns.some((re) => re.test(q)))?.problem ?? null;
}

/**
 * Why NOWWW is showing this merchant, in words that are true.
 *
 * Featured is an operator's placement; closest is measured; "N items in Fast
 * Food" is counted from the merchant's own shelf. No rating, popularity or speed
 * claim is made, because none is known.
 */
export function relevanceFor(merchant: ExploreMerchant, context: { closestId?: string | null; matches?: number; inWhat?: string }): string {
  if (merchant.proposalOnly) return "Proposal storefront · ordering unavailable";
  if (merchant.featured) return "Featured on NOWWW";
  if (context.closestId && context.closestId === merchant.id) return "Closest to you";
  if (context.matches && context.inWhat) return context.matches + (context.matches === 1 ? " item" : " items") + " in " + context.inWhat;
  if (merchant.deliversToYou === true) return "Within estimated delivery range";
  if (Number.isFinite(nearest(merchant))) return "Nearby listing · delivery unconfirmed";
  return merchant.productCount + " items listed";
}
