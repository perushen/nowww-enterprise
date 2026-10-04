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
