/**
 * Noah's keyword search, used when no model is reasoning over the catalogue.
 *
 * It used to count every word of three letters or more found anywhere inside
 * a product's name: "Dhal and rice from Copper Chimney for collection" brought
 * up KFC's "Bucket For 1" (for) and a sandwich (s-and-wich), and "rice" would
 * have matched "Price". Now a product answers only on whole words the customer
 * meant, and a store the customer names is where the answer comes from.
 */

type Searchable = { name: string; category: string; merchant?: string | null; proposalOnly?: boolean; priceConfirmed?: boolean };

/** Orderable first, as Explore lists them: a live store's confirmed price, then the rest. */
const orderable = (p: Searchable) => (p.proposalOnly ? 2 : 0) + (p.priceConfirmed === false ? 1 : 0);

/** Words that carry no product meaning in a request. */
const FILLER = new Set([
  "the", "and", "for", "from", "with", "some", "any", "please", "pls", "thanks", "thank",
  "want", "need", "get", "buy", "order", "make", "can", "could", "would", "you", "have", "has",
  "what", "how", "much", "many", "where", "this", "that", "these", "those", "there", "here",
  "near", "nearby", "today", "tonight", "now", "just", "also", "too", "more", "less",
  "collect", "collection", "collecting", "deliver", "delivery", "delivered", "pickup", "pick",
  "send", "bring", "find", "show", "give", "like", "love", "looking", "look", "about", "into",
  "does", "did", "sell", "sells", "stock", "got", "they", "them", "their", "your", "our", "its", "are", "was",
]);

/** Words in store names that say nothing about which store: "Umkomaas", "Market". */
const GENERIC_STORE = new Set(["umkomaas", "market", "store", "shop", "supermarket", "food", "lover", "astron", "express", "the"]);

function singular(word: string) {
  if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) return word.slice(0, -1);
  return word;
}

/** Lower-case words, filler dropped before singling, so "this" is not read as "thi". */
function words(text: string, dropFiller = false) {
  const raw = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g) ?? [];
  return (dropFiller ? raw.filter((w) => !FILLER.has(w)) : raw).map(singular);
}

/** The products that answer `searched`, best first. */
export function keywordMatches<T extends Searchable>(searched: string, catalogue: T[]): T[] {
  const asked = [...new Set(words(searched, true).filter((w) => w.length >= 3))];
  if (!asked.length) return [];

  // A store named by a word of its own ("Copper", "KFC", "FreshStop").
  const storeWords = new Map<string, Set<string>>();
  for (const p of catalogue) {
    if (!p.merchant || storeWords.has(p.merchant)) continue;
    storeWords.set(p.merchant, new Set(words(p.merchant).filter((w) => w.length >= 3 && !GENERIC_STORE.has(w))));
  }
  const named = [...storeWords].filter(([, ws]) => asked.some((w) => ws.has(w))).map(([m]) => m);
  const naming = new Set(named.flatMap((m) => [...storeWords.get(m)!]));
  const wanted = asked.filter((w) => !naming.has(w));

  const pool = named.length ? catalogue.filter((p) => p.merchant && named.includes(p.merchant)) : catalogue;
  // "Something from Copper Chimney" with no product word: that store's list.
  if (!wanted.length) return named.length ? pool : [];

  return pool
    .map((product) => {
      const own = new Set(words(`${product.name} ${product.category}`));
      return { product, score: wanted.filter((w) => own.has(w)).length };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || orderable(a.product) - orderable(b.product))
    .map((r) => r.product);
}

type ConciergeListing = Searchable & { id: string; stockRemaining?: number | null; servedHot?: boolean };
const PACK = /\b(\d{1,5}(?:[.,]\d{1,3})?)\s*(kg|g|ml|l)\b/gi;
const IDENTIFIER = /\b(?:sku|product\s+code|item\s*#)\s*[:#]?\s*([a-z0-9][a-z0-9_-]{1,95})\b/i;
const equivalents = (s: string) => s.replace(/\bcoca[\s-]+cola\b/gi, "coke");
export function conciergeExactLookupRequested(text: string) {
  // Explicit catalogue references must not be resolved by a language model.
  // A mass/volume token only pins a direct request, not a recipe or an
  // informational question about pack sizes.
  return IDENTIFIER.test(text) || (/^\s*(?:find|show|look up|search for|get me)\b/i.test(text) && packs(text).length > 0);
}

function packs(text: string) {
  return [...text.matchAll(PACK)].map(([, value, suffix]) => {
    const unit = suffix.toLowerCase();
    const amount = Number(value.replace(",", ".")) * (unit === "kg" || unit === "l" ? 1000 : 1);
    return { amount, unit: unit.endsWith("g") ? "g" : "ml" };
  }).filter(p => Number.isFinite(p.amount) && p.amount > 0);
}

const localAlternatives = [
  { query: /^(?:cold|soft|fizzy) drink(?:s)?$/i,
    match: (p: ConciergeListing) => /\b(?:coke|pepsi|sprite|fanta|stoney|soda|tonic|ginger beer|soft drink|cold drink)\b/i.test(equivalents(p.name)) },
  { query: /^(?:family meal|family combo|chicken family meal)s?$/i,
    match: (p: ConciergeListing) => p.servedHot === true && /\b(?:whole|full) chicken\b/i.test(p.name) &&
      /\b(?:combo|meal|chips|rolls)\b/i.test(p.name) },
];

/** Bounded, read-only catalogue shortlist. Semantic aliases are deliberately
 * limited to known local intents. An exact reference, size or variant never
 * becomes permission to swap to a different item. No asset or catalogue text
 * is an instruction, and no ranking creates a quote, reservation or order. */
export function conciergeShortlist<T extends ConciergeListing>(searched: string, catalogue: T[]) {
  const eligible = catalogue.filter(p => p.priceConfirmed === true && !p.proposalOnly &&
    (p.stockRemaining == null || (Number.isSafeInteger(p.stockRemaining) && p.stockRemaining > 0)));
  const normalized = equivalents(searched);
  const requestedPacks = packs(normalized);
  const correctPack = (product: T) => {
    const listedPacks = packs(product.name);
    return requestedPacks.every(size => listedPacks.some(p => p.amount === size.amount && p.unit === size.unit));
  };
  const id = IDENTIFIER.exec(searched)?.[1];
  if (id) {
    const exact = eligible.filter(p => p.id === id || p.id.toLowerCase() === id.toLowerCase());
    return { matches: exact.length === 1 && correctPack(exact[0]) ? exact : [] as T[], related: false };
  }
  const noPacks = normalized.replace(PACK, " ");
  // Broad grocery browse is explicit; it is not a fallback for a failed
  // product or pack lookup. A headcount is neither a SKU nor a price.
  if (!requestedPacks.length &&
      /^groceries(?:\s+for\s+\d{1,3}(?:\s+(?:people|guests|persons|pax))?)?$/.test(noPacks.trim().toLowerCase().replace(/[.!?]+$/, ""))) {
    return { matches: eligible.filter(p => /^(?:grocery|groceries|food)$/i.test(p.category)), related: false };
  }
  const productQuery = noPacks.trim().replace(/\s(?:after|before)\s\d{1,2}(?::[0-5]\d)?(?:\s*[ap]m)?[.!?]*$/i, "");
  const wanted = words(productQuery, true).filter(w => w.length >= 2);
  if (!wanted.length) return { matches: [] as T[], related: false };
  const keyword = eligible.filter(p => {
    const itemWords = new Set(words(equivalents(p.name).replace(PACK, " ")));
    return correctPack(p) && wanted.every(w => itemWords.has(w));
  });
  if (keyword.length) return { matches: keyword, related: false };

  // The exact phrase rule prevents "diet cold drink", "no cold drink" or an
  // explicit 2 L request turning into an unreviewed, materially different item.
  const compact = words(noPacks, true).join(" ");
  const alias = !requestedPacks.length && localAlternatives.find(a => a.query.test(compact));
  return { matches: alias ? eligible.filter(p => /^(grocery|groceries|food)$/i.test(p.category) && alias.match(p)) : [] as T[],
    related: Boolean(alias) };
}
