/**
 * Matching a customer's words against a product name.
 *
 * This is the search that runs when Noah's reasoning is off, which is the
 * default and therefore what the pilot runs on. It scored a product by how many
 * of the customer's words appeared in its name, which sounds harmless until you
 * notice it is an exact substring test:
 *
 *   "I need a burger"  ->  Beef Snack Burger
 *   "I need burgers"   ->  nothing at all
 *
 * A shopper who types a plural, which is most of them when buying more than one,
 * found an empty shelf. So a word now matches its singular and its plural too.
 *
 * Deliberately not a stemmer. A real one would fold "wings" and "winging", and
 * would also fold things nobody wants folded in a food catalogue. This handles
 * exactly the English plural endings, which is the whole of the measured defect.
 */

/** Words worth searching on. Two letters and under match too much to be useful. */
export function catalogueWords(text: string): string[] {
  return text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
}

/**
 * The other forms of a word a product name might carry it in.
 *
 * The word as typed is NOT included: it is matched differently, and by a
 * different rule. See scoreProduct.
 */
export function derivedForms(word: string): string[] {
  const forms = new Set<string>();

  // Plural to singular.
  if (word.endsWith("ies") && word.length > 4) forms.add(word.slice(0, -3) + "y");
  else if (/(?:s|x|z|ch|sh)es$/.test(word) && word.length > 4) forms.add(word.slice(0, -2));
  else if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) forms.add(word.slice(0, -1));

  // Singular to plural, for a shopper who types fewer letters than the label.
  if (!word.endsWith("s")) {
    forms.add(/(?:s|x|z|ch|sh)$/.test(word) ? word + "es" : word + "s");
    if (word.endsWith("y") && word.length > 3) forms.add(word.slice(0, -1) + "ies");
  }

  forms.delete(word);
  return [...forms];
}

/**
 * How many of the customer's words this product's text carries.
 *
 * Two rules, and the difference between them is the whole point:
 *
 *   the word AS TYPED matches anywhere in the text, exactly as it always has.
 *     That is what lets "wors" find Boerewors and "choc" find a Chocolate Slab,
 *     which is how people here actually type. Keeping it means this change
 *     cannot lose a match that used to work.
 *
 *   a DERIVED form must match a whole word. "kits" yields "kit", and a stem
 *     loose in the middle of a name finds Skittles and Kitten -- measured, not
 *     imagined. Anchored to a word it finds test kits and nothing else, while
 *     "rolls" still finds Boerewors Roll without dragging in Rolling Papers.
 *
 * So the additions are precise and the existing behaviour is untouched.
 */
export function scoreProduct(words: readonly string[], text: string): number {
  const haystack = text.toLowerCase();
  const bag = new Set(haystack.match(/[a-z]+/g) ?? []);
  return words.filter((word) =>
    haystack.includes(word) || derivedForms(word).some((form) => bag.has(form))).length;
}

/**
 * Whether a product's text satisfies everything the shopper typed.
 *
 * For a filter box rather than a ranked search: every word has to appear, in any
 * order, so each word narrows the shelf instead of emptying it. A query with no
 * searchable word in it -- one or two letters -- falls back to matching the raw
 * text, so typing "2l" still filters.
 */
export function matchesQuery(query: string, text: string): boolean {
  const words = catalogueWords(query);
  if (!words.length) return text.toLowerCase().includes(query.trim().toLowerCase());
  return scoreProduct(words, text) === words.length;
}
