/** Customer instructions constrain suggestions; they never authorise a purchase. */
export type NoahConstraints = {
  budget?: { maximumCents: number; inclusive: boolean; currency: "ZAR" };
  invalidBudget?: boolean;
  merchant?: { name: string; scope: "meat" | "all" };
  dietary?: { halal?: boolean; vegan?: boolean; vegetarian?: boolean; avoid?: string[]; unresolved?: boolean };
};

const AMOUNT = "(?:\\d{1,3}(?:[ ,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
const BUDGET = new RegExp(`\\b(under|below|less than|at most|up to|no more than|budget(?: is| of)?|maximum(?: of)?)\\s*(?:R|ZAR\\s*)?\\s*(${AMOUNT})(?!\\d|[.,]\\d)`, "gi");
const RAND_CORRECTION = new RegExp(`\\b((?:R|ZAR)\\s*${AMOUNT})(?!\\d|[.,]\\d)\\s*,?\\s+not\\s+(?:R|ZAR)\\s*${AMOUNT}(?!\\d|[.,]\\d)`, "gi");
const RAND_AMOUNT = new RegExp(`\\b(R|ZAR)\\s*(${AMOUNT})(?!\\d|[.,]\\d)`, "gi");
// Kosher certification is not supported by this catalogue evidence schema.
// Never silently convert that request into an unrestricted product selection.
const UNSUPPORTED_DIETARY = /\bkosher\b/i;
// A named store is literal evidence from the customer, not a fuzzy match to a
// similarly named merchant. Stop before headcounts, budgets, sides or method.
const MERCHANT = /\bfrom\s+([^,;.!?\n]+?)(?=\s+(?:for\s+(?:\d|one|two|three|four|five|six|seven|eight|nine|ten|twelve|collection|delivery|pickup)|under\b|below\b|with\b|and\b|medium\b|rice\b|please\b|only\b|today\b|tonight\b)|[,;.!?\n]|$)/i;
const MERCHANT_SWITCH = /\b(?:use(?=\s+(?:FreshStop|Food\s*Lover|Checkers|Pick\s*n\s*Pay|Shoprite|Spar|Woolworths)\b)|switch (?:the (?:store|merchant) )?to|change (?:the )?(?:store|merchant) to)\s+([^,;.!?\n]+?)(?=\s+(?:instead|please|for|under|below|with|and)\b|[,;.!?\n]|$)/i;
export const MEAT_WORDS = /\b(meat|mutton|lamb|beef|chicken|pork|bacon|boerewors|chops|steak|mince|sausages?|dro[eë]wors|biltong|gelatin|gelatine|fish|salmon|tuna|prawns?)\b/i;

function randCents(value: string): number | null {
  let clean = value.replace(/ /g, "");
  // Comma groups are thousands; a final one/two-digit comma is decimal.
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(clean)) clean = clean.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(clean)) clean = clean.replace(",", ".");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= 1_000_000_000 ? cents : null;
}

export function readNoahConstraints(message: string): NoahConstraints {
  // A correction may name the positive amount first; the rejected
  // amount is never a later spending instruction.
  message = message.replace(RAND_CORRECTION, "$1");
  const result: NoahConstraints = {};
  const dietary: NonNullable<NoahConstraints["dietary"]> = {};
  if (/\bhal+a+l\b/i.test(message)) dietary.halal = true;
  if (/\bvegan\b/i.test(message)) dietary.vegan = true;
  if (/\bvegetarian\b/i.test(message)) dietary.vegetarian = true;
  const allergens: Record<string, string> = { peanuts: "peanut", peanut: "peanut", nuts: "tree-nut", nut: "tree-nut", "tree nuts": "tree-nut", milk: "milk", dairy: "milk", eggs: "egg", egg: "egg", soy: "soy", soya: "soy", wheat: "wheat", gluten: "gluten", sesame: "sesame", fish: "fish", shellfish: "shellfish" };
  const avoid = new Set<string>();
  for (const [word, allergen] of Object.entries(allergens)) {
    if (new RegExp(`(?:\\b(?:no|without|avoid|allergic to)\\s+(?:any\\s+)?${word}\\b|\\b${word}[ -]free\\b|\\b${word}\\s+allerg(?:y|ies)\\b)`, "i").test(message)) avoid.add(allergen);
  }
  // Explicit exclusion lists, bounded to allergen words. Do not scan unrelated
  // positive ingredients later in the sentence as if they were exclusions.
  const allergenWords = Object.keys(allergens).sort((a, b) => b.length - a.length).join("|");
  const lists = new RegExp(`\\b(?:no|without|avoid|allergic to)\\s+(?:any\\s+)?((?:${allergenWords})(?:\\s*(?:,\\s*(?:(?:and|or)\\b\\s*)?|(?:and|or)\\b|&)\\s*(?:${allergenWords}))*)\\b`, "gi");
  for (const list of message.matchAll(lists)) {
    for (const word of list[1].toLowerCase().split(/\s*(?:,|\band\b|\bor\b|&)\s*/)) if (allergens[word]) avoid.add(allergens[word]);
  }
  if (avoid.has("tree-nut") && /(?:\b(?:no|without|avoid|allergic to)\s+(?:any\s+)?nuts\b|\bnut[s]?[ -]free\b|\bnuts\s+allerg)/i.test(message)) avoid.add("peanut");
  if (avoid.size) dietary.avoid = [...avoid];
  if (/\ballerg(?:y|ies|ic|ens?)\b/i.test(message) && !avoid.size) dietary.unresolved = true;
  if (UNSUPPORTED_DIETARY.test(message)) dietary.unresolved = true;
  if (Object.keys(dietary).length) result.dietary = dietary;
  const explicit = [...message.matchAll(BUDGET)];
  const amounts = explicit.length ? explicit : [...message.matchAll(RAND_AMOUNT)];
  const last = amounts.at(-1);
  if (last) {
    const maximumCents = randCents(last[2]);
    if (maximumCents === null) result.invalidBudget = true;
    else result.budget = { maximumCents, inclusive: !/^(under|below|less than)$/i.test(last[1]), currency: "ZAR" };
  } else if (/\b(?:under|below|less than|at most|up to|no more than|budget(?: is| of)?|maximum(?: of)?)\s*(?:R(?=\s|\d|\b)|(?:ZAR|USD|EUR|GBP)(?=\s|\d|\b)|[$€£])/i.test(message)) {
    result.invalidBudget = true;
  }
  const named = MERCHANT_SWITCH.exec(message) ?? MERCHANT.exec(message);
  if (named) {
    const name = named[1].trim().replace(/\s+/g, " ");
    const before = message.slice(Math.max(0, named.index - 45), named.index);
    const personalOrigin = /\b(?:i(?:'m| am)|we(?:'re| are)|you(?:'re| are)|coming|come|moving|move)\s*$/i.test(before);
    if (name && name.length <= 100 && !personalOrigin && !/^(scratch|my pantry|the pantry|home)$/i.test(name)) {
      result.merchant = { name, scope: MEAT_WORDS.test(before) ? "meat" : "all" };
    }
  }
  return result;
}

/** A merchant named Braai must not become a second braai recipe. */
export function withoutMerchantClause(message: string): string {
  return message.replace(MERCHANT_SWITCH, " ").replace(MERCHANT, " ");
}

export function withoutConstraintClauses(message: string): string {
  return withoutMerchantClause(message).replace(BUDGET, " ");
}

export function noahConstraintsFromTurns(turns: string[]): NoahConstraints {
  let result: NoahConstraints = {};
  for (const turn of turns) {
    result = mergeNoahConstraints(result, readNoahConstraints(turn));
  }
  // A later supported exclusion may resolve an unspecified allergy, but it
  // cannot establish evidence for an unsupported certification requirement.
  if (turns.some(turn => UNSUPPORTED_DIETARY.test(turn))) {
    result.dietary = { ...result.dietary, unresolved: true };
  }
  return result;
}

/** Omitted requirements survive follow-ups; a new basket is the explicit reset boundary. */
export function mergeNoahConstraints(previous: NoahConstraints, next: NoahConstraints): NoahConstraints {
  const result = { ...previous, ...next };
  if (next.dietary) {
    result.dietary = { ...previous.dietary, ...next.dietary, avoid: [...new Set([...(previous.dietary?.avoid ?? []), ...(next.dietary.avoid ?? [])])] };
    if (next.dietary.avoid?.length && !next.dietary.unresolved) delete result.dietary.unresolved;
  }
  if (next.budget) delete result.invalidBudget;
  if (next.invalidBudget) delete result.budget;
  return result;
}

export function sameMerchant(left: string, right: string): boolean {
  const normalise = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  return normalise(left) === normalise(right);
}

export function fitsNoahBudget(totalCents: number, budget: NonNullable<NoahConstraints["budget"]>): boolean {
  return Number.isSafeInteger(totalCents) && totalCents >= 0 &&
    (budget.inclusive ? totalCents <= budget.maximumCents : totalCents < budget.maximumCents);
}

export function budgetIssue(totalCents: number, constraints: NoahConstraints): string | null {
  if (constraints.invalidBudget) return "I couldn't read that budget safely. Please give the maximum amount in rand, for example R600.";
  if (!constraints.budget || fitsNoahBudget(totalCents, constraints.budget)) return null;
  const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
  return `The matched items alone cost ${money(totalCents)}, which doesn't fit your ${constraints.budget.inclusive ? "maximum" : "under"} ${money(constraints.budget.maximumCents)} budget. Delivery and any other fees aren't included. I haven't prepared a basket; change the budget or the requested items before continuing.`;
}
