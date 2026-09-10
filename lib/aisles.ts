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
