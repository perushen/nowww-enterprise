/**
 * Noah's meal plans: "a braai for 10, halaal, with dessert" or "mutton bunnies
 * for 4" turned into everything the meal needs, scaled to the people, then
 * matched against what NOWWW actually lists.
 *
 * Directive §9 and §10: understand, then prepare, then let the customer review.
 * The knowledge here (what a braai needs, how much meat per person) is general
 * cooking knowledge and is labelled as such. Every product, price and store in
 * a plan comes from the catalogue; nothing is invented, and a line with no
 * listed product is said to be missing rather than quietly dropped.
 *
 * Pure: no database, no framework. The caller passes the catalogue in.
 */

export type PlanProduct = {
  id: string;
  name: string;
  priceCents: number;
  vendorId: string;
  merchant: string;
  category: string;
  proposalOnly: boolean;
  priceConfirmed: boolean;
};

type Unit = "kg" | "each" | "litre";

type Line = {
  /** What the customer reads: "Boerewors". */
  item: string;
  /** Words that find it in a product name, most specific first. */
  search: string[];
  /** Words that rule a match out: "bread" must not match "bread flour". */
  exclude?: string[];
  unit: Unit;
  /** How much per person, in `unit`. */
  perPerson?: number;
  /** A fixed amount whatever the group size, such as one bag of braai salt. */
  fixed?: number;
  /** A meat line: halaal matters here. */
  meat?: boolean;
  /** Nice to have; its absence is mentioned more lightly. */
  optional?: boolean;
};

type Recipe = {
  id: "braai" | "bunny" | "dessert";
  title: (people: number, options: PlanOptions) => string;
  lines: (options: PlanOptions) => Line[];
  method?: (people: number, options: PlanOptions) => string;
};

export type PlanOptions = {
  halaal: boolean;
  dessert: boolean;
  protein: "mutton" | "chicken" | "beans" | "lamb" | "beef";
};

const BRAAI: Recipe = {
  id: "braai",
  title: (n, o) => `A braai for ${n}${o.halaal ? ", halaal" : ""}${o.dessert ? ", with dessert" : ""}`,
  lines: () => [
    { item: "Boerewors", search: ["boerewors", "wors"], unit: "kg", perPerson: 0.15, meat: true },
    { item: "Lamb chops", search: ["lamb chop", "chops"], unit: "kg", perPerson: 0.15, meat: true },
    { item: "Chicken pieces", search: ["chicken braai pack", "chicken pieces", "chicken drumsticks", "chicken"], exclude: ["stock", "spice", "nugget"], unit: "kg", perPerson: 0.2, meat: true },
    { item: "Bread rolls", search: ["bread roll", "rolls"], unit: "each", perPerson: 1.5 },
    { item: "Maize meal for pap", search: ["maize meal", "mielie meal", "mealie meal", "pap"], unit: "kg", perPerson: 0.1 },
    { item: "Chakalaka", search: ["chakalaka"], unit: "each", perPerson: 0.2 },
    { item: "Potatoes for potato salad", search: ["potatoes", "potato"], exclude: ["chips", "crisps"], unit: "kg", perPerson: 0.15 },
    { item: "Mayonnaise", search: ["mayonnaise", "mayo"], unit: "each", fixed: 1 },
    { item: "Tomatoes", search: ["tomatoes", "tomato"], exclude: ["sauce", "paste", "puree", "can"], unit: "kg", perPerson: 0.1 },
    { item: "Lettuce", search: ["lettuce"], unit: "each", perPerson: 0.2 },
    { item: "Braai spice", search: ["braai salt", "braai spice", "braai seasoning"], unit: "each", fixed: 1 },
    { item: "Charcoal", search: ["charcoal", "briquettes", "braai wood", "firewood"], unit: "each", perPerson: 0.2 },
    { item: "Firelighters", search: ["firelighters", "firelighter"], unit: "each", fixed: 1 },
    { item: "Soft drinks", search: ["soft drink", "cola", "coke", "cream soda", "fanta", "sprite"], unit: "litre", perPerson: 0.7 },
    { item: "Ice", search: ["ice bag", "bag of ice", "ice cubes", "ice"], exclude: ["ice cream", "iced"], unit: "each", perPerson: 0.2, optional: true },
    { item: "Paper plates", search: ["paper plates", "plates"], unit: "each", fixed: 1, optional: true },
  ],
  method: (n) =>
    `For ${n}: light the coals about 45 minutes before you want to cook and wait for white ash. ` +
    "Boerewors takes about 15 minutes, turned often; lamb chops about 4 minutes a side; chicken 30–40 minutes over moderate coals, turned, until the juices run clear. " +
    "Make the pap and potato salad while the fire settles, and warm the chakalaka last.",
};

const BUNNY: Recipe = {
  id: "bunny",
  title: (n, o) => `${o.protein === "beans" ? "Bean" : o.protein === "chicken" ? "Chicken" : "Mutton"} bunny chow for ${n}${o.halaal ? ", halaal" : ""}${o.dessert ? ", with dessert" : ""}`,
  lines: (o) => [
    o.protein === "chicken"
      ? { item: "Chicken thighs", search: ["chicken thighs", "chicken"], exclude: ["stock", "spice", "nugget"], unit: "kg", perPerson: 0.25, meat: true }
      : o.protein === "beans"
        ? { item: "Sugar beans", search: ["sugar beans", "beans"], exclude: ["baked beans", "green beans"], unit: "kg", perPerson: 0.1 }
        : { item: "Mutton, cubed on the bone", search: ["mutton", "lamb curry", "lamb"], exclude: ["chop"], unit: "kg", perPerson: 0.25, meat: true },
    { item: "Potatoes", search: ["potatoes", "potato"], exclude: ["chips", "crisps"], unit: "kg", perPerson: 0.15 },
    { item: "Onions", search: ["onions", "onion"], exclude: ["soup", "powder", "spring"], unit: "kg", perPerson: 0.08 },
    { item: "Tomatoes", search: ["tomatoes", "tomato"], exclude: ["sauce", "paste", "puree"], unit: "kg", perPerson: 0.1 },
    { item: "Curry masala", search: ["masala", "curry powder"], exclude: ["garam"], unit: "each", fixed: 1 },
    { item: "Garam masala", search: ["garam masala"], unit: "each", fixed: 1, optional: true },
    { item: "Ginger and garlic", search: ["ginger and garlic", "ginger & garlic", "garlic", "ginger"], unit: "each", fixed: 1 },
    { item: "Curry leaves", search: ["curry leaves"], unit: "each", fixed: 1, optional: true },
    { item: "Cooking oil", search: ["sunflower oil", "cooking oil", "oil"], exclude: ["olive", "engine", "baby"], unit: "each", fixed: 1 },
    { item: "Unsliced white bread", search: ["unsliced white", "white bread", "bread loaf", "bread"], exclude: ["roll", "crumbs", "flour", "brown", "whole wheat"], unit: "each", perPerson: 0.25 },
    { item: "Dhania (coriander)", search: ["dhania", "coriander"], unit: "each", fixed: 1, optional: true },
    { item: "Carrots for sambals", search: ["carrots", "carrot"], exclude: ["cake", "juice"], unit: "kg", perPerson: 0.08, optional: true },
  ],
  method: (n, o) =>
    `For ${n}: brown the onions in oil with the whole spices, add the ginger and garlic, then the masala. ` +
    (o.protein === "beans"
      ? "Add the soaked, parboiled beans with the tomatoes and simmer until thick, adding the potatoes for the last 20 minutes. "
      : `Add the ${o.protein === "chicken" ? "chicken" : "mutton"} and brown it, then the tomatoes; simmer covered ${o.protein === "chicken" ? "about 30 minutes" : "about 1½ hours, until tender"}, adding the potatoes for the last 25 minutes. `) +
    "Finish with garam masala and dhania. Cut each loaf into quarters, hollow them out, fill with curry, and serve the soft bread 'virgin' on top with carrot sambals.",
};

const DESSERT_LINES: Line[] = [
  { item: "Malva pudding", search: ["malva"], unit: "each", perPerson: 1 / 6 },
  { item: "Ice cream", search: ["ice cream"], unit: "litre", perPerson: 0.15 },
  { item: "Custard", search: ["custard"], unit: "litre", perPerson: 0.1, optional: true },
];

/** What the customer asked for, read from their words. Null when it is not a meal Noah plans. */
export function readMealRequest(message: string): { recipe: Recipe; people: number; options: PlanOptions } | null {
  const text = message.toLowerCase();
  const recipe = /\bbunn(y|ies)\b|bunny chow/.test(text) ? BUNNY : /\bbraai\b/.test(text) ? BRAAI : null;
  if (!recipe) return null;
  const count = /\b(?:for|feed|feeds|serves?|of)\s+(\d{1,3})\b/.exec(text) ?? /\b(\d{1,3})\s*(?:people|persons|guests|pax|of us|adults)\b/.exec(text);
  const people = Math.min(Math.max(count ? Number(count[1]) : 4, 1), 60);
  const protein: PlanOptions["protein"] =
    /\bchicken\b/.test(text) ? "chicken" : /\bbeans?\b/.test(text) ? "beans" : /\blamb\b/.test(text) ? "lamb" : "mutton";
  return {
    recipe,
    people,
    options: {
      halaal: /\bhal+a+l\b/.test(text),
      dessert: /\b(dessert|pudding|something sweet|sweets)\b/.test(text),
      protein,
    },
  };
}

/**
 * A pack size read from a product name: "Boerewors 1kg", "Coke 2L",
 * "Rolls 6 pack". Null when the name does not say, and then the plan says so
 * rather than guessing how many to buy.
 */
export function packSize(name: string): { amount: number; unit: Unit } | null {
  const n = name.toLowerCase().replace(",", ".");
  const kg = /(\d+(?:\.\d+)?)\s*kg\b/.exec(n);
  if (kg) return { amount: Number(kg[1]), unit: "kg" };
  const g = /(\d+(?:\.\d+)?)\s*g\b/.exec(n);
  if (g) return { amount: Number(g[1]) / 1000, unit: "kg" };
  const l = /(\d+(?:\.\d+)?)\s*(?:l|litre|liter)s?\b/.exec(n);
  if (l) return { amount: Number(l[1]), unit: "litre" };
  const ml = /(\d+(?:\.\d+)?)\s*ml\b/.exec(n);
  if (ml) return { amount: Number(ml[1]) / 1000, unit: "litre" };
  const pack = /(\d+)\s*(?:pack|pk|s\b|x\b|pieces|piece)|\bx\s*(\d+)\b/.exec(n);
  if (pack) return { amount: Number(pack[1] ?? pack[2]), unit: "each" };
  return null;
}

const HALAAL_NAMED = /\bhal+a+l\b/i;

function matches(product: PlanProduct, line: Line, halaal: boolean) {
  const name = product.name.toLowerCase();
  if (line.exclude?.some((word) => name.includes(word))) return false;
  // Whole words, plurals allowed: "ice" must not match "iceberg lettuce".
  if (!line.search.some((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?\\b`).test(name))) return false;
  // Halaal cannot be checked from a listing. Meat is only offered when the
  // store itself names it halaal, and even then the plan says so plainly.
  if (halaal && line.meat && !HALAAL_NAMED.test(product.name)) return false;
  return true;
}

function need(line: Line, people: number) {
  return line.fixed ?? (line.perPerson ?? 0) * people;
}

function quantityFor(product: PlanProduct, line: Line, people: number): { quantity: number; sized: boolean } {
  const amount = need(line, people);
  const size = packSize(product.name);
  if (size && size.unit === line.unit && size.amount > 0) {
    return { quantity: Math.min(20, Math.max(1, Math.ceil(amount / size.amount - 1e-9))), sized: true };
  }
  if (line.unit === "each") return { quantity: Math.min(20, Math.max(1, Math.ceil(amount - 1e-9))), sized: true };
  return { quantity: 1, sized: false };
}

function describeNeed(line: Line, people: number) {
  const amount = need(line, people);
  if (line.unit === "kg") return amount >= 1 ? `${(Math.round(amount * 10) / 10).toString().replace(".", ",")} kg` : `${Math.round(amount * 1000)} g`;
  if (line.unit === "litre") {
    const litres = Math.round(amount * 10) / 10;
    return `${litres.toString().replace(".", ",")} ${litres === 1 ? "litre" : "litres"}`;
  }
  return `${Math.max(1, Math.ceil(amount - 1e-9))}`;
}

export type PlanItem = {
  productId: string;
  name: string;
  /** The listing's category, which the basket checks: one kind of order at a time. */
  category: string;
  quantity: number;
  unitCents: number;
  /** The meal line it fills: "Boerewors". */
  for: string;
  /** How much the meal needs: "1,5 kg". */
  need: string;
  /** False when the pack size could not be read, so the quantity is a guess of one. */
  sized: boolean;
  /** Named halaal by the store; NOWWW has not checked a certificate. */
  halaalNamed?: boolean;
};

export type MealPlan = {
  title: string;
  people: number;
  stores: Array<{
    vendorId: string;
    merchant: string;
    proposalOnly: boolean;
    items: PlanItem[];
    subtotalCents: number;
  }>;
  missing: Array<{ item: string; need: string; optional: boolean; reason: "not_listed" | "halaal_unverified" }>;
  notes: string[];
  method: string | null;
};

/** The most stores one plan will use: each is a separate checkout. */
const MAX_STORES = 3;

/**
 * Build the plan. Stores are chosen greedily: the one that fills the most
 * lines first, so the customer pays at as few places as possible; a price
 * the store has not confirmed is avoided when a confirmed one exists.
 */
export function buildMealPlan(request: NonNullable<ReturnType<typeof readMealRequest>>, catalogue: PlanProduct[]): MealPlan {
  const { recipe, people, options } = request;
  const lines = [...recipe.lines(options), ...(options.dessert ? DESSERT_LINES : [])];
  const usable = catalogue.filter((p) => !p.proposalOnly);

  const candidates = new Map<Line, PlanProduct[]>();
  for (const line of lines) {
    const found = usable.filter((p) => matches(p, line, options.halaal))
      .sort((a, b) => Number(b.priceConfirmed) - Number(a.priceConfirmed) || a.priceCents - b.priceCents);
    candidates.set(line, found);
  }

  const chosenStores: string[] = [];
  const remaining = new Set(lines.filter((l) => candidates.get(l)!.length));
  while (remaining.size && chosenStores.length < MAX_STORES) {
    const counts = new Map<string, number>();
    for (const line of remaining) {
      for (const vendor of new Set(candidates.get(line)!.map((p) => p.vendorId))) counts.set(vendor, (counts.get(vendor) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!best) break;
    chosenStores.push(best[0]);
    for (const line of [...remaining]) if (candidates.get(line)!.some((p) => p.vendorId === best[0])) remaining.delete(line);
  }

  const stores = new Map<string, MealPlan["stores"][number]>();
  const missing: MealPlan["missing"] = [];
  for (const line of lines) {
    // Never the same product for two lines: the next candidate, or say it's missing.
    const used = new Set([...stores.values()].flatMap((st) => st.items.map((i) => i.productId)));
    const pick = candidates.get(line)!.find((p) => chosenStores.includes(p.vendorId) && !used.has(p.id));
    if (!pick) {
      const halaalBlocked = options.halaal && line.meat && usable.some((p) => matches(p, line, false));
      missing.push({ item: line.item, need: describeNeed(line, people), optional: Boolean(line.optional), reason: halaalBlocked ? "halaal_unverified" : "not_listed" });
      continue;
    }
    const store = stores.get(pick.vendorId) ?? { vendorId: pick.vendorId, merchant: pick.merchant, proposalOnly: pick.proposalOnly, items: [], subtotalCents: 0 };
    const { quantity, sized } = quantityFor(pick, line, people);
    store.items.push({
      productId: pick.id, name: pick.name, category: pick.category, quantity, unitCents: pick.priceCents,
      for: line.item, need: describeNeed(line, people), sized,
      ...(options.halaal && line.meat ? { halaalNamed: true } : {}),
    });
    store.subtotalCents += quantity * pick.priceCents;
    stores.set(pick.vendorId, store);
  }

  const notes: string[] = [];
  if (options.halaal) {
    notes.push("Halaal: NOWWW can't check halaal certificates. Meat is only included when the store names it halaal — confirm the certificate with the store before you pay.");
  }
  if (stores.size > 1) {
    notes.push(`This plan uses ${stores.size} stores. Each is its own order and payment — NOWWW can't combine stores in one checkout yet.`);
  }
  if ([...stores.values()].some((s) => s.items.some((i) => !i.sized))) {
    notes.push("Where a product doesn't say its pack size, I've put 1 — check the quantity before you pay.");
  }

  return {
    title: recipe.title(people, options),
    people,
    stores: [...stores.values()],
    missing,
    notes,
    method: recipe.method ? recipe.method(people, options) : null,
  };
}

/** One sentence for Noah's reply, true to the plan it introduces. */
export function planSummary(plan: MealPlan) {
  const found = plan.stores.reduce((n, s) => n + s.items.length, 0);
  const required = plan.missing.filter((m) => !m.optional).length;
  if (!found) return `${plan.title}. I worked out what you'd need, but none of it is listed on NOWWW near you yet.`;
  return `${plan.title}. I found ${found} of the things you'll need at ${plan.stores.length === 1 ? plan.stores[0].merchant : `${plan.stores.length} stores`}` +
    (required ? `; ${required} ${required === 1 ? "isn't" : "aren't"} listed.` : ".") +
    " Check the quantities, then put each store's items in your basket.";
}
