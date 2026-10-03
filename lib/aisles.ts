/**
 * Shop aisles — how a customer walks a store.
 *
 * Deliberately not the same thing as a product's `category`. Category decides
 * what a basket IS: commerceType maps it to GROCERY, BEAUTY or FASHION, and a
 * basket must be one of them. Aisles are navigation, so a customer can put a
 * burger and a cooldrink in the same basket while both remain grocery.
 *
 * One shared vocabulary rather than free text per merchant, so two stores in the
 * same town do not end up with "Cool drinks" and "Beverages" side by side.
 */

// Shop order, roughly the walk from the hot counter to the till.
export const AISLES = [
  "Fast food",
  "Ready meals",
  "Bakery",
  "Fresh produce",
  "Butchery",
  "Deli",
  "Dairy & eggs",
  "Beverages",
  "Snacks",
  "Sweets & chocolate",
  "Chilled treats",
  "Frozen",
  "Pantry",
  "Groceries",
  "Household",
  "Personal care",
  "Health & beauty",
  "Tobacco",
] as const;

export type Aisle = (typeof AISLES)[number];

export function isAisle(value: unknown): value is Aisle {
  return typeof value === "string" && (AISLES as readonly string[]).includes(value);
}

/**
 * The words a grocer's own spreadsheet uses for an aisle, mapped onto the shared
 * list. A store's first import used to fail on "Dairy" and "Meat", which no
 * merchant would think to rename; the list stays one vocabulary, but a common
 * word for one of its aisles is understood rather than refused.
 */
const ALIASES: Record<string, Aisle> = {
  "dairy": "Dairy & eggs",
  "eggs": "Dairy & eggs",
  "dairy and eggs": "Dairy & eggs",
  "milk": "Dairy & eggs",
  "cheese": "Dairy & eggs",
  "meat": "Butchery",
  "butcher": "Butchery",
  "butchers": "Butchery",
  "poultry": "Butchery",
  "fish": "Butchery",
  "seafood": "Butchery",
  "meat & fish": "Butchery",
  "meat and fish": "Butchery",
  "deli counter": "Deli",
  "delicatessen": "Deli",
  "cold meats": "Deli",
  "fruit & veg": "Fresh produce",
  "fruit and veg": "Fresh produce",
  "fruit & vegetables": "Fresh produce",
  "fruit and vegetables": "Fresh produce",
  "produce": "Fresh produce",
  "vegetables": "Fresh produce",
  "fruit": "Fresh produce",
  "drinks": "Beverages",
  "cool drinks": "Beverages",
  "cooldrinks": "Beverages",
  "soft drinks": "Beverages",
  "bread": "Bakery",
  "frozen foods": "Frozen",
  "food cupboard": "Pantry",
  "dry goods": "Pantry",
  "cleaning": "Household",
  "toiletries": "Personal care",
  "sweets": "Sweets & chocolate",
  "chocolates": "Sweets & chocolate",
};

/**
 * The shared aisle a merchant meant, from their own word for it. Exact names
 * match without regard to case; common synonyms map to the shared name. Null
 * when the word is not one we can place with confidence.
 */
export function resolveAisle(word: string): Aisle | null {
  const wanted = word.trim().toLowerCase().replace(/\s+/g, " ");
  if (!wanted) return null;
  return AISLES.find((a) => a.toLowerCase() === wanted) ?? ALIASES[wanted] ?? null;
}

/** Where an unrecognised or missing aisle goes, so nothing is ever unreachable. */
export const UNSORTED = "Other";

export function aisleOf(value: unknown): string {
  return isAisle(value) ? value : UNSORTED;
}

/**
 * Aisles in shop order, keeping only those that actually hold something.
 *
 * An empty aisle is worse than no aisle: it reads as a section the store has run
 * out of, rather than one it never stocked.
 */
export function presentAisles(values: Array<string | null | undefined>): string[] {
  const held = new Set(values.map(aisleOf));
  const ordered = (AISLES as readonly string[]).filter((a) => held.has(a));
  return held.has(UNSORTED) ? [...ordered, UNSORTED] : ordered;
}
