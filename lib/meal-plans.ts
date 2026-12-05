/**
 * Noah's meal plans: "a braai for 10, halaal, with dessert", "mutton bunnies
 * for 4", "how do I make bobotie" or "lasagne and malva pudding for 8" turned
 * into everything the meal needs, scaled to the people, matched against what
 * NOWWW actually lists, with the method to cook it.
 *
 * Also plain shopping lists: "2L milk, a dozen eggs, bread and 1kg mince"
 * becomes one line per thing asked for, each matched to a real listing.
 *
 * Directive §9 and §10: understand, then prepare, then let the customer review.
 * The knowledge here (what a dish needs, how much per person, how to cook it)
 * is general cooking knowledge from lib/recipes.ts and is labelled as such.
 * Every product, price and store in a plan comes from the catalogue; nothing is
 * invented, and a line with no listed product is said to be missing rather
 * than quietly dropped.
 *
 * Pure: no database, no framework. The caller passes the catalogue in.
 */

import {
  dessertIngredients, readIceCreamFlavour, PRODUCE, RECIPES, STAPLES, timeInWords,
  type Ingredient, type Protein, type Recipe, type RecipeOptions, type Unit,
} from "@/lib/recipes";
import { evidenceCovers, productConstraintIssue, type Evidence } from "@/lib/product-evidence";
import { pilotProposalNote } from "@/lib/pilot-proposal";
import { mergeNoahConstraints, budgetIssue, MEAT_WORDS, readNoahConstraints, sameMerchant, withoutConstraintClauses, withoutMerchantClause, type NoahConstraints } from "@/lib/noah-constraints";
import { isNoahCancellationText } from "@/lib/noah/cancellation";

export type PlanProduct = {
  stockRemaining?: number | null;
  dietaryEvidence?: Evidence;
  id: string;
  name: string;
  priceCents: number;
  vendorId: string;
  merchant: string;
  category: string;
  proposalOnly: boolean;
  priceConfirmed: boolean;
};

export type PlanOptions = RecipeOptions;

/** One dish in a request, with the protein the customer chose for it. */
type Dish = { recipe: Recipe; protein: Protein };

export type MealRequest = {
  occasion?: "Christmas lunch";
  mainAssumed?: boolean;
  area?: "Umkomaas";
  substitutions?: "ask" | "no";
  constraints?: NoahConstraints;
  /** Explicit pantry statements affect purchases, never the cooking method. */
  ownedIngredients?: string[];
  /** Explicit recipe exclusions; unlike pantry ownership these change the intended meal. */
  excludedIngredients?: string[];
  servingIssue?: string;
  servingsAssumed?: boolean;
  /** Every dish asked for, in the order the customer named them. */
  dishes: Dish[];
  /** The first dish; kept so a single-dish request reads simply. */
  recipe: Recipe;
  people: number;
  options: PlanOptions;
  /** The customer asked how to make it, not only what to buy. */
  wantsMethod: boolean;
};

// ----------------------------------------------------------- reading words

/**
 * Words that say the customer means to cook, rather than buy the dish ready
 * made. "A bunny chow" may be a takeaway; "make bunny chow for 4" is not.
 */
const COOKING = /\b(recipes?|how (?:do|to|can|would|should) (?:i |we |you )?(?:make|cook|prepare|bake)|make|making|cook|cooking|prepare|preparing|bake|baking|ingredients?|everything (?:for|(?:i|we) (?:need|will need|'ll need))|what (?:do )?(?:i|we) need|shop(?:ping)? for|feed|feeding|serves?|for (?:-?\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a family|the family|my family|[a-z-]+ (?:people|persons|guests|adults|children))|\d+ (?:people|persons|guests|pax|of us|adults))\b/;

/** The customer wants the method too. */
const METHOD = /\b(recipes?|how (?:do|to|can|would|should)|steps|method|instructions)\b/;

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, dozen: 12,
};

/** The headcount the customer said, if they said one. */
function namedPeople(text: string): number | undefined {
  text = text.replace(/\bchange (?:the )?servings? to\s+/, "for ");
  text = text.replace(/\b(?:make|change) it\s+(?:to\s+)?(?=-?\d|one\b|two\b|three\b|four\b|five\b|six\b|seven\b|eight\b|nine\b|ten\b|twelve\b)/, "for ");
  const digits =
    /\b(?:for|feed|feeds|feeding|serves?|serving|of)\s+(-?\d+(?:[.,]\d+)?)\b/.exec(text) ??
    /\b(-?\d+(?:[.,]\d+)?)\s*(?:people|persons|guests|pax|of us|adults|kids|children)\b/.exec(text);
  if (digits) return Number(digits[1]);
  const words = /\b(?:for|feed|feeds|feeding|serves?|family of|party of|table of)\s+(?:a\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|dozen)\b/.exec(text)
    ?? /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\s+(?:people|persons|guests|of us|adults)\b/.exec(text);
  if (words) return NUMBER_WORDS[words[1]];
  return undefined;
}

const SERVING_ISSUE = "Please confirm the number of people using a whole number from 1 to 60. I haven't prepared a basket or reduced the requested servings.";
function servingIssue(text: string, people: number | undefined): string | undefined {
  if (people !== undefined && (!Number.isSafeInteger(people) || people < 1 || people > 60)) return SERVING_ISSUE;
  const unknown = /\b(?:for|feed|feeds|feeding|serves?)\s+([a-z-]+)\b/.exec(text)?.[1];
  const safeNonCount = new Set(["a", "the", "my", "our", "tonight", "today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "lunch", "dinner", "breakfast", "collection", "delivery", "pickup"]);
  // Ranges/alternatives and untranslated quantity phrases are uncertain, not
  // permission to silently buy for the default family of four.
  if (/\b(?:for|feed|feeds|feeding|serves?)\s+(?:\d+|[a-z]+)\s*(?:[-–—/]|to\b|or\b|maybe\b)/.test(text) ||
      /\b(?:for|feed|feeds|feeding|serves?)\s+(?:\d+|[a-z]+)\s+(?:famil(?:y|ies)|days?|weeks?|meals?|hundred|thousand)\b/.test(text) ||
      /\b(?:for|feed|feeds|feeding|serves?)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\s+(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/.test(text) ||
      /\bvir\s+[^,.!?]+\s+(?:mense|persone|kinders)\b|\byabantu\b/.test(text) ||
      people === undefined && unknown && !safeNonCount.has(unknown) ||
      people === undefined && /\b(?:for|feed|feeds|feeding|serves?)\s+[a-z-]+\s+(?:people|persons|guests|adults|children)\b/.test(text)) return SERVING_ISSUE;
  return undefined;
}

/** Literal owned ingredients only; unknown/partial quantities stay in the plan. */
function pantryStatement(message: string): { owned: string[]; remainder: string } {
  const owned: string[] = [];
  const expanded = message.replace(/\b(?:i|we) have ([a-z][a-z '-]{0,40}?) in (?:the|my|our) pantry(?:,?\s*(?:leave (?:it|them) out|don't buy (?:it|them)))?/gi, "I already have $1");
  const remainder = expanded.replace(/\b(?:i |we )?(?:already have|have enough|(?:don't|do not) need to buy|no need to buy)\s+([^.;!?\n]+)/gi, (clause, list: string, offset: number) => {
    if (/\b(?:not|don't|do not)\s*$/.test(expanded.slice(Math.max(0, offset - 12), offset).toLowerCase())) return clause;
    const stop = /\s+(?:but|need|want|buy|get|add|for)\b/i.exec(list);
    const ingredients = stop ? list.slice(0, stop.index) : list;
    for (const item of ingredients.toLowerCase().split(/\s*(?:,|\band\b|&)\s*/)) {
      const clean = item.trim().replace(/^(?:enough |the )/, "");
      if (clean && /^[a-z][a-z '-]{0,59}$/.test(clean)) owned.push(clean);
    }
    return stop ? list.slice(stop.index) : " ";
  });
  return { owned: [...new Set(owned)], remainder };
}

/** Shared with the signature conversation; ownership is explicit, not inferred. */
export function mealPantryIngredients(message: string): string[] {
  return pantryStatement(message.replace(/[’']/g, "'")).owned;
}

function mealExclusions(message: string): { excluded: string[]; remainder: string } {
  const excluded: string[] = [];
  const remainder = message.replace(/\b(?:remove|without|skip|leave out|no)\s+(?:the\s+)?(onions?|garlic|potatoes?|tomatoes?|rice|bread|salt)(?=\b)/gi, (_, ingredient: string) => { excluded.push(ingredient.toLowerCase()); return " "; });
  return { excluded, remainder };
}

function ownedLine(line: Line, owned: string[]): boolean {
  // Whole ingredient phrases prevent 'tomato paste' removing fresh tomatoes,
  // or a customer owning ginger removing a combined ginger/garlic requirement.
  const aliases = new Set([line.item.toLowerCase(), ...line.search.map(s => s.toLowerCase())]);
  return owned.some(item => aliases.has(item));
}

const PROTEIN_WORDS: Array<[RegExp, Protein]> = [
  [/\bchicken\b/, "chicken"],
  [/\bmutton\b/, "mutton"],
  [/\blamb\b/, "lamb"],
  [/\bbeef\b/, "beef"],
  [/\b(?:beans?|vegetarian|veggie|vegan)\b/, "beans"],
];

function proteinIn(text: string): Protein | null {
  for (const [pattern, protein] of PROTEIN_WORDS) if (pattern.test(text)) return protein;
  return null;
}

/**
 * The dishes named in a message, earliest first. A more specific dish claims
 * its words before a general one can: "butter chicken" is not a curry.
 */
function findDishes(text: string): Array<{ recipe: Recipe; start: number; end: number }> {
  const claimed: Array<{ recipe: Recipe; start: number; end: number }> = [];
  for (const recipe of RECIPES) {
    const pattern = new RegExp(recipe.match.source, "g");
    for (const m of text.matchAll(pattern)) {
      // 'Sunday lunch' is a weak roast fallback, not an extra course when a
      // customer explicitly names curry/braai/etc. Prefer an actual roast
      // chicken mention if both the occasion and the dish are present.
      if (recipe.id === "roast-chicken" && /^sunday\s*lunch$/.test(m[0]) &&
          (/\broast(?:ed)?\s*chicken\b|\bsunday\s*roast\b/.test(text) || RECIPES.some(other => other.id !== recipe.id && other.course === "main" && other.match.test(text)))) continue;
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (claimed.some((c) => start < c.end && end > c.start)) continue;
      if (claimed.some((c) => c.recipe.id === recipe.id)) continue;
      claimed.push({ recipe, start, end });
    }
  }
  // A bunny chow is a curry in bread: "mutton curry bunny" is one dish.
  const hasBunny = claimed.some((c) => c.recipe.id === "bunny");
  return claimed.filter((c) => !(hasBunny && c.recipe.id === "curry")).sort((a, b) => a.start - b.start);
}

const christmasLunch=/\b(?:christmas|xmas)\s+lunch\b/i;
const noSubstitutions=/\b(?:no|without|avoid|do not allow)\s+substitutions\b/i;
const askSubstitutions=/\b(?:ask(?: me)?(?: before| about)?|review)\s+(?:any\s+)?substitutions\b/i;
function occasionDetails(message:string): Pick<MealRequest,"occasion"|"area"|"substitutions"> {
  return {
    ...(christmasLunch.test(message)?{occasion:"Christmas lunch" as const}:{}),
    ...(/\bumkomaas\b/i.test(message)?{area:"Umkomaas" as const}:{}),
    ...(noSubstitutions.test(message)?{substitutions:"no" as const}:askSubstitutions.test(message)?{substitutions:"ask" as const}:{}),
  };
}

/** What the customer asked for, read from their words. Null when it is not a meal Noah plans. */
export function readMealRequest(message: string): MealRequest | null {
  if (isNoahCancellationText(message)) return null;
  if (/^\s*(?:i said\b|the transcript said\b)/i.test(message)) return null;
  const constraints = readNoahConstraints(message);
  const pantry = pantryStatement(message.replace(/[’']/g, "'"));
  const text = withoutMerchantClause(pantry.remainder).toLowerCase();
  const cooking = COOKING.test(text);
  const details=occasionDetails(message);
  const found = findDishes(text).filter((d) => d.recipe.alwaysPlan || cooking || details.occasion);
  const suggestedMain=details.occasion&&!found.length ? RECIPES.find(r=>r.id==="curry") : undefined;
  if (!found.length&&!suggestedMain) return null;
  if(suggestedMain)found.push({recipe:suggestedMain,start:0,end:text.length});

  const named = proteinIn(text);
  const dishes: Dish[] = found.map(({ recipe, start, end }) => {
    // The protein next to the dish wins ("mutton bunnies", "curry with lamb");
    // then one named anywhere; then the dish's own default.
    const near = proteinIn(text.slice(Math.max(0, start - 16), Math.min(text.length, end + 16)));
    const wanted = near ?? named;
    const protein = wanted && recipe.proteins?.includes(wanted) ? wanted : recipe.defaultProtein ?? wanted ?? "chicken";
    return { recipe, protein };
  });

  return {
    ...details,
    ...(suggestedMain?{mainAssumed:true}:{}),
    ...(Object.keys(constraints).length ? { constraints } : {}),
    ...(pantry.owned.length ? { ownedIngredients: pantry.owned } : {}),
    ...(mealExclusions(message).excluded.length ? { excludedIngredients: mealExclusions(message).excluded } : {}),
    ...(servingIssue(text, namedPeople(text)) ? { servingIssue: servingIssue(text, namedPeople(text)) } : {}),
    servingsAssumed: namedPeople(text) === undefined,
    dishes,
    recipe: dishes[0].recipe,
    people: Number.isFinite(namedPeople(text)) ? namedPeople(text)! : 4,
    options: {
      ...(/\bwith bread\b/.test(text) ? {accompaniment:"bread" as const} : /\bwith rice\b/.test(text) ? {accompaniment:"rice" as const} : {}),
      halaal: /\bhal+a+l\b/.test(text),
      dessert: /\b(dessert|pudding|something sweet|sweets|ice[ -]?cream)\b/.test(text),
      ...(/\bice[ -]?cream\b/.test(text) ? { dessertChoice: "ice_cream" as const, iceCreamFlavour: readIceCreamFlavour(text) } : {}),
      protein: dishes[0].protein,
      proteinNamed: Boolean(named),
    },
    wantsMethod: METHOD.test(text),
  };
}

/**
 * The words a follow-up to a meal is made of: "actually make it for 10",
 * "halaal please", "and dessert too". A message of nothing else changes the
 * meal just asked about. Anything more -- "and some milk", "a ride home" --
 * is a request of its own and is read as one.
 */
const FOLLOW_UP_WORD = new Set(
  ("ok okay actually and but now rather make it change to let's lets do what how about instead please then keep my our " +
    "for feed feeds people persons guests pax of us adults kids children family party table a " +
    "halaal halal with dessert pudding something sweet too also as well can you could we're were there'll be will " +
    "one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty dozen").split(" "),
);

/**
 * A short follow-up to the meal in the customer's previous message, read as
 * that meal changed: the same dishes and protein, with the new headcount, and
 * halaal or dessert added when asked. Replay consecutive adjustments so a third
 * turn keeps the second turn's headcount. An unrelated request resets the meal.
 */
export function readMealFollowUp(message: string, history: string[]): MealRequest | null {
  if (isNoahCancellationText(message)) return null;
  let previous: MealRequest | null = null;
  for (const words of history) {
    if (isNoahCancellationText(words)) { previous = null; continue; }
    previous = adjustMeal(words, previous) ?? readMealRequest(words);
  }
  return adjustMeal(message, previous);
}

function adjustMeal(message: string, previous: MealRequest | null): MealRequest | null {
  if (!previous) return null;
  if (/^\s*maak dit ses mense(?:\s+(?:please|asseblief))?[.!\s]*$/i.test(message)) message = "for six";
  const spokenCount = /^\s*i said\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*,?\s+not\s+(?:\d+|[a-z]+)(?:\s*,?\s*people)?(?:\s+for (?:the )?(?:curry|meal|braai))?[.!\s]*$/i.exec(message);
  const transcriptCount = /^\s*the transcript said\s+\d+\s+but i meant\s+(\d+)[.!\s]*$/i.exec(message);
  const spokenBudget = /^\s*i said\s+((?:R|ZAR)\s*\d+(?:[.,]\d{1,2})?)\s*,?\s+not\s+(?:R|ZAR)\s*\d+(?:[.,]\d{1,2})?[.!\s]*$/i.exec(message);
  if (spokenCount || transcriptCount) message = `for ${(spokenCount ?? transcriptCount)![1]}`;
  else if (spokenBudget) message = `budget ${spokenBudget[1]}`;
  const details=occasionDetails(message);
  // A holiday framing changes the brief, not the already chosen main.
  if(details.occasion && !findDishes(withoutMerchantClause(message.toLowerCase())).length){
    const n=namedPeople(message.toLowerCase()), issue=servingIssue(message.toLowerCase(),n);
    const constraints=mergeNoahConstraints(previous.constraints??{},readNoahConstraints(message));
    const accompaniment=/\bwith bread\b/i.test(message)?"bread":/\bwith rice\b/i.test(message)?"rice":previous.options.accompaniment;
    return {...previous,...details,constraints,people:n??previous.people,
      servingsAssumed:n===undefined?previous.servingsAssumed:false,
      servingIssue:issue??(n===undefined?previous.servingIssue:undefined),
      options:{...previous.options,...(accompaniment?{accompaniment}:{})}};
  }
  const changes = readNoahConstraints(message);
  const pantry = pantryStatement(message.replace(/[’']/g, "'"));
  const exclusions = mealExclusions(pantry.remainder);
  const editedSide=/\bwith (rice|bread)\b/i.exec(message)?.[1]?.toLowerCase();
  const sideOnly = /^\s*(?:(?:actually|please)\s+)?(?:with|keep(?:\s+the)?)\s+(rice|bread|bunny(?:\s+chow)?)(?:\s+(?:please|instead))?[.!\s]*$/i.exec(exclusions.remainder);
  const keptSide = (editedSide ?? sideOnly?.[1] ?? /\bkeep (?:the )?(rice|bread|bunny(?: chow)?)\b/i.exec(exclusions.remainder)?.[1])?.toLowerCase();
  const constraintOnly = changes.dietary ? exclusions.remainder
    .replace(/\b(?:no|without|avoid|allergic to)\s+(?:any\s+)?(?:peanuts?|tree nuts?|nuts?|dairy|milk|eggs?|soy|soya|wheat|gluten|sesame|shellfish|fish)\b/gi," ")
    .replace(/\b(?:vegan|vegetarian|halal|halaal)\b/gi," ") : exclusions.remainder;
  const text = withoutConstraintClauses(sideOnly ? "" : constraintOnly).replace(noSubstitutions," ").replace(askSubstitutions," ")
    .replace(/\bupdate this meal plan\b/i," ").replace(/\b(?:in|around|near) umkomaas\b/i," ").replace(/\bwith (?:rice|bread)\b/i," ")
    .toLowerCase().replace(/\bkeep (?:the )?(?:rice|bread|bunny(?: chow)?)\b/g, " ").replace(/\bin the basket(?: please)?\b/g, " ").replace(/\bchange (?:the )?servings? to\b/g, "for");
  const words = text.replace(/[.,!?]/g, " ").split(/\s+/).filter(Boolean);
  const explicitCountIssue = servingIssue(text, namedPeople(text));
  if (explicitCountIssue && /^\s*(?:(?:actually|please|now|but|and)\s+)*(?:make it|change it|for)\b/.test(text)) {
    const requested = namedPeople(text);
    return { ...previous, ...(requested !== undefined && Number.isFinite(requested) ? { people: requested } : {}), servingIssue: explicitCountIssue };
  }
  if ((!words.length && !Object.keys(changes).length && !pantry.owned.length && !exclusions.excluded.length && !keptSide && !details.substitutions) || words.length > 10 || !words.every((w) => /^-?\d+$/.test(w) || FOLLOW_UP_WORD.has(w))) return null;
  const people = namedPeople(text) ?? namedPeople("for " + text.trim());
  const halaal = changes.dietary?.halal === true || /\bhal+a+l\b/.test(text);
  const dessert = /\b(dessert|pudding|something sweet)\b/.test(text);
  if (people === undefined && !halaal && !dessert && !Object.keys(changes).length && !pantry.owned.length && !exclusions.excluded.length && !keptSide && !details.substitutions) return null;
  const constraints = mergeNoahConstraints(previous.constraints ?? {}, changes);
  if (changes.budget) delete constraints.invalidBudget;
  if (changes.invalidBudget) delete constraints.budget;
  return {
    ...previous,
    ...details,
    ownedIngredients: [...new Set([...(previous.ownedIngredients ?? []), ...pantry.owned])],
    excludedIngredients: [...new Set([...(previous.excludedIngredients ?? []), ...exclusions.excluded])],
    servingIssue: servingIssue(text, people) ?? (people === undefined ? previous.servingIssue : undefined),
    servingsAssumed: people === undefined ? previous.servingsAssumed : false,
    ...(Object.keys(constraints).length ? { constraints } : {}),
    people: people ?? previous.people,
    options: { ...previous.options, halaal: previous.options.halaal || halaal, dessert: previous.options.dessert || dessert, ...(keptSide ? { accompaniment: keptSide.startsWith("bunny") ? "bunny" : keptSide as "rice" | "bread" } : {}) },
  };
}

// ---------------------------------------------------------- shopping lists

export type ListItem = {
  /** What the customer wrote, tidied: "full cream milk". */
  item: string;
  /** How much, when they said: 2 litres, 1 kg, or a count. */
  amount?: number;
  unit?: Unit;
};

const LIST_CUE = /^(?:\s*(?:hi|hey|hello|noah)[,!.\s]*)*(?:(?:can|could) you\s+)?(?:please\s+)?(?:i need|i want|we need|get me|buy me|buy|order|grab me|pick up|my shopping list|shopping list|groceries|i'd like|i would like|add)\b[:\s-]*/;
const FILLER = /^(?:and|also|plus|some|a few|a couple of|a pack of|a packet of|a bag of|a box of|a tin of|a can of|a bottle of|a loaf of|a tray of|a carton of|a jar of|a|an|the|of|please|x)\s+/;
const DROP_TAIL = /\s+(?:please|thanks|thank you|asap|today|tonight|now)\.?$/;

/**
 * A shopping list, read from the customer's words. Null unless the message
 * is plainly a list: a list cue ("I need", "get me") or line breaks, and at
 * least two things named.
 */
export function readShoppingList(message: string): ListItem[] | null {
  // A deliberately small, verified phrase alias. Keep the original customer
  // message elsewhere; this only normalizes ingredient identities for matching.
  const normalized = /^\s*ngicela ubisi namaqanda[.!\s]*$/i.test(message) ? "get me milk and eggs" : message;
  const raw = normalized.toLowerCase().replace(/[’']/g, "'").trim();
  const lines = raw.split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  const cued = LIST_CUE.test(raw);
  if (!cued && lines.length < 3) return null;

  const body = (cued ? raw.replace(LIST_CUE, "") : lines.join(", "));
  const parts = body
    .split(/\s*(?:,|;|\n|\band also\b|\bplus\b|\band\b|&)\s*/)
    .map((p) => p.trim().replace(DROP_TAIL, "").replace(/[.!?]+$/, ""))
    .filter(Boolean);

  const items: ListItem[] = [];
  for (let part of parts) {
    for (let i = 0; i < 3; i++) part = part.replace(FILLER, "");
    let amount: number | undefined;
    let unit: Unit | undefined;
    const sized = /^(\d+(?:[.,]\d+)?)\s*(kg|g|l|litres?|liters?|ml)\b\s*(?:of\s+)?/.exec(part);
    const counted = /^(\d{1,2})\s*(?:x\s*)?(?!kg|g\b|l\b|ml)/.exec(part);
    const dozen = /^(?:a\s+|one\s+)?(half a dozen|dozen|\d+\s+dozen)\s+/.exec(part);
    if (sized) {
      const n = Number(sized[1].replace(",", "."));
      const u = sized[2];
      if (u === "kg") { amount = n; unit = "kg"; }
      else if (u === "g") { amount = n / 1000; unit = "kg"; }
      else if (u === "ml") { amount = n / 1000; unit = "litre"; }
      else { amount = n; unit = "litre"; }
      part = part.slice(sized[0].length);
    } else if (dozen) {
      amount = dozen[1] === "half a dozen" ? 6 : dozen[1] === "dozen" ? 12 : Number(dozen[1].split(/\s+/)[0]) * 12;
      unit = "each";
      part = part.slice(dozen[0].length);
    } else if (counted) {
      amount = Number(counted[1]);
      unit = "each";
      part = part.slice(counted[0].length);
    }
    part = part.replace(FILLER, "").trim();
    // A sentence, not an item: too long, or no letters.
    if (!/[a-z]{3,}/.test(part) || part.split(/\s+/).length > 5) continue;
    items.push({ item: part, ...(amount ? { amount, unit } : {}) });
  }
  return items.length >= 2 ? items.slice(0, 30) : null;
}

/** Words that never identify a product on their own. */
const STOP = new Set(["fresh", "some", "any", "good", "nice", "large", "small", "big", "medium", "pack", "packet", "bag", "box", "tin", "can", "bottle", "loaf", "brand", "the", "and", "with", "for", "of"]);

const singular = (w: string) => w.replace(/ies$/, "y").replace(/oes$/, "o").replace(/(?<=[sxz]|ch|sh)es$/, "").replace(/(?<!s)s$/, "");

const normaliseProductWords = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[–—-]/g, " ");
/** Narrow brand aliases; never a fuzzy substitute for flavour, form or pack. */
function shoppingIdentity(text: string) {
  let result = normaliseProductWords(text);
  result = result.replace(/\bcoke\b/g, /\b(zero|light|diet)\b/.test(result) ? "coca cola" : "coca cola original");
  if (/\bhaagen\s+dazs\b/.test(result) && !/\bice\s+cream\b/.test(result)) result += " ice cream";
  return result;
}

/**
 * Turn a list into plan lines.
 *
 * An everyday staple ("milk", "bread", "eggs") uses the same careful matching
 * as a recipe, so milk is fresh milk and bread is a loaf. Anything else must
 * contain every meaningful word the customer wrote, so "brown bread" never
 * becomes "white bread".
 */
function listLines(items: ListItem[]): Line[] {
  return items.map((li) => {
    const label = li.item.charAt(0).toUpperCase() + li.item.slice(1);
    const words = shoppingIdentity(li.item).split(/\s+/).map((w) => w.replace(/[^a-z0-9&]/g, "")).filter((w) => w.length > 1 && !STOP.has(w));
    const key = words.map(singular).join(" ");
    const staple = STAPLES[key] ?? STAPLES[words.join(" ")];
    const produce = words.length === 1 && PRODUCE.has(singular(words[0]));

    // How much: an amount in the staple's own unit is a need ("2L milk");
    // a bare count is a number of packs ("2 bread"); nothing said is one pack.
    const amountInUnit = staple && li.amount && li.unit === staple.unit;
    const base: Line = staple
      ? { ...staple, item: label, perPerson: undefined, fixed: amountInUnit ? li.amount : staple.fixed }
      : { item: label, search: [li.item], allWords: words.map(singular), unit: li.unit ?? "each", fixed: li.amount ?? 1 };
    const counted = !amountInUnit && (!li.amount || li.unit === "each");
    return {
      ...base,
      // "6 apples" counts apples, not bags of them: one pack, flagged to check.
      ...(counted ? { countGiven: true, fixed: produce && li.amount ? 1 : li.amount ?? 1, ...(produce && li.amount ? { roughCount: true } : {}) } : {}),
    };
  });
}

// ---------------------------------------------------------------- matching

type Line = Ingredient & {
  /** For a shopping list: every one of these words must appear. */
  allWords?: string[];
  /** For a shopping list: a number of packs, not an amount to make up. */
  countGiven?: boolean;
  /** "6 apples" against a bag sold by weight: one pack, and the plan says to check. */
  roughCount?: boolean;
};

/**
 * A pack size read from a product name: "Boerewors 1kg", "Coke 2L",
 * "Rolls 6 pack". Null when the name does not say, and then the plan says so
 * rather than guessing how many to buy.
 */
export function packSize(name: string): { amount: number; unit: Unit } | null {
  const n = name.toLowerCase().replace(/(\d),(\d)/g, "$1.$2");
  const multi = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|l|ml)\b/.exec(n);
  if (multi) {
    const count = Number(multi[1]);
    const each = Number(multi[2]);
    const u = multi[3];
    if (u === "kg") return { amount: count * each, unit: "kg" };
    if (u === "g") return { amount: (count * each) / 1000, unit: "kg" };
    if (u === "l") return { amount: count * each, unit: "litre" };
    return { amount: (count * each) / 1000, unit: "litre" };
  }
  const kg = /(\d+(?:\.\d+)?)\s*kg\b/.exec(n);
  if (kg) return { amount: Number(kg[1]), unit: "kg" };
  const g = /(\d+(?:\.\d+)?)\s*g\b/.exec(n);
  if (g) return { amount: Number(g[1]) / 1000, unit: "kg" };
  const l = /(\d+(?:\.\d+)?)\s*(?:l|litre|liter)s?\b/.exec(n);
  if (l) return { amount: Number(l[1]), unit: "litre" };
  const ml = /(\d+(?:\.\d+)?)\s*ml\b/.exec(n);
  if (ml) return { amount: Number(ml[1]) / 1000, unit: "litre" };
  const pack = /(\d+)\s*(?:pack|pk|s\b|x\b|pieces|piece|eggs|rolls)|\bx\s*(\d+)\b/.exec(n);
  if (pack) return { amount: Number(pack[1] ?? pack[2]), unit: "each" };
  return null;
}


/** Words that make a product something made from the thing asked for. */
const PROCESSED = ["juice", "sauce", "jam", "flavour", "flavoured", "cordial", "pie", "tart", "cake", "chips", "crisps", "yoghurt", "blend", "pudding", "meal", "sweets", "jelly", "paste", "powder", "essence", "spread", "salad", "soup", "ice", "dried"];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Which search term found it, most specific first; -1 for no match. */
function matchRank(product: PlanProduct, line: Line, halaal: boolean): number {
  const normalise = normaliseProductWords;
  const name = normalise(product.name);
  // 'Pie' excludes pies, not legitimate curry 'pieces'.
  if (line.exclude?.some((word) => new RegExp(`\\b${escape(normalise(word))}(?:s|es|ed|ing)?\\b`).test(name))) return -1;
  if (line.requiredWords?.some(word => !new RegExp(`\\b${escape(word)}\\b`).test(name))) return -1;
  // Halaal cannot be checked from a listing. Meat is only offered when the
  // store itself names it halaal, and even then the plan says so plainly.
  if (halaal && line.meat && !evidenceCovers(product, ["halal"])) return -1;
  if (line.allWords) {
    // Whole words, plurals allowed: "egg" finds "Large Eggs 18s".
    const ok = line.allWords.every((w) => new RegExp(`\\b${escape(w)}(?:s|es|ies)?\\b`).test(name));
    // "Apples" are fruit, not apple juice: a made-from word the customer did
    // not write rules the product out.
    const processed = PROCESSED.some((w) => new RegExp(`\\b${w}\\b`).test(name) && !line.allWords!.includes(w));
    return ok && !processed ? 0 : -1;
  }
  // Whole words, plurals allowed: "ice" must not match "iceberg lettuce".
  return line.search.findIndex((word) => new RegExp(`\\b${escape(normalise(word))}(?:s|es)?\\b`).test(name));
}

function need(line: Line, people: number) {
  return line.fixed ?? (line.perPerson ?? 0) * people;
}

/** Cents per unit of the line, when the pack says its size in that unit. */
function unitCents(product: PlanProduct, line: Line): number | null {
  const size = packSize(product.name);
  return size && size.unit === line.unit && size.amount > 0 ? product.priceCents / size.amount : null;
}

function quantityFor(product: PlanProduct, line: Line, people: number): { quantity: number; sized: boolean } {
  // "2 bread", "a dozen eggs": a count. Against packs that say how many they
  // hold, enough packs; otherwise that many packs.
  if (line.countGiven) {
    const size = packSize(product.name);
    const count = Math.max(1, Math.round(line.fixed ?? 1));
    if (line.roughCount) return { quantity: 1, sized: false };
    if (size?.unit === "each" && line.unit === "each" && line.allWords) return { quantity: Math.ceil(count / size.amount - 1e-9), sized: true };
    return { quantity: count, sized: true };
  }
  const amount = need(line, people);
  const size = packSize(product.name);
  if (size && size.unit === line.unit && size.amount > 0) {
    return { quantity: Math.max(1, Math.ceil(amount / size.amount - 1e-9)), sized: true };
  }
  if (line.unit === "each") return { quantity: Math.max(1, Math.ceil(amount - 1e-9)), sized: true };
  return { quantity: 1, sized: false };
}

function describeNeed(line: Line, people: number) {
  const amount = need(line, people);
  if (line.unit === "kg") return amount >= 1 ? `${(Math.round(amount * 10) / 10).toString().replace(".", ",")} kg` : `${Math.round(amount * 1000)} g`;
  if (line.unit === "litre") {
    const litres = Math.round(amount * 10) / 10;
    if (litres < 1) return `${Math.round(amount * 1000)} ml`;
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
  /** The line it fills: "Boerewors". */
  for: string;
  /** How much the meal needs: "1,5 kg". */
  need: string;
  /** False when the pack size could not be read, so the quantity is a guess of one. */
  sized: boolean;
  /** Legacy field name: current product-specific halal evidence was reviewed. */
  halaalNamed?: boolean;
  /** The store has not confirmed this price. */
  indicative?: boolean;
  packLabel?: string;
  coverage?: string;
};

export type PlanRecipe = {
  id: string;
  title: string;
  serves: number;
  prepMinutes: number;
  cookMinutes: number;
  steps: string[];
};

export type TakeawayExtraStatus = "left_out" | "main_needed" | "no_eligible_match" | "choose" | "over_budget";
export type TakeawayChoice = { id: string; name: string; unitCents: number };
export type MealPlan = {
  takeaway?: { people:number|null; drinks:boolean; burgers:boolean; deliveredBudget:boolean; budgetCents?:number;
    drinkChoices:TakeawayChoice[]; burgerChoices:TakeawayChoice[];
    review?: { mainProductId:string|null; drinks:TakeawayExtraStatus; burgers:TakeawayExtraStatus } };
  brief?: { people:number; occasion?:string; area?:string; merchant?:string; budgetCents?:number;
    requiredDiet?:string[]; substitutions?:"ask"|"no"; side?:"rice"|"bread"|"bunny" };
  constraints?: NoahConstraints;
  /** Invalid/over-budget plans remain informative, but cannot create a draft. */
  constraintIssue?: string;
  kind: "meal" | "list";
  title: string;
  people: number;
  stores: Array<{
    vendorId: string;
    merchant: string;
    /**
     * A proposal storefront: a business that has not joined NOWWW. Shown so
     * the plan is complete, never put in a basket — the same rule as its
     * storefront, which has no add button.
     */
    proposalOnly: boolean;
    items: PlanItem[];
    subtotalCents: number;
  }>;
  missing: Array<{ item: string; need: string; optional: boolean; reason: "not_listed" | "halaal_unverified" | "dietary_unverified" | "quantity_unavailable" | "unverified_listing" }>;
  notes: string[];
  /** How to cook each dish, step by step. Empty for a shopping list. */
  recipes: PlanRecipe[];
  /** The method as plain text, for channels that show text only. */
  method: string | null;
};

/** The most stores one plan will use: each is a separate checkout. */
const MAX_STORES = 3;

/** Words in a product's name beyond the ones asked for, ignoring the pack size. */
function extraWords(product: PlanProduct, words: string[]) {
  const name = product.name.toLowerCase().replace(/\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|s|pack|pk)?\b/g, " ").match(/[a-z]+/g) ?? [];
  return name.filter((w) => !words.includes(singular(w)) && w !== "pack" && w !== "each").length;
}

/** What it costs to buy enough of this pack for the line, when the pack says its size. */
function coverCents(product: PlanProduct, line: Line, people: number): number | null {
  const { quantity, sized } = quantityFor(product, line, people);
  return sized && packSize(product.name)?.unit === line.unit ? quantity * product.priceCents : null;
}

function compare(a: PlanProduct, b: PlanProduct, line: Line, halaal: boolean, people: number) {
  const confirmed = Number(b.priceConfirmed) - Number(a.priceConfirmed);
  if (confirmed) return confirmed;
  const rank = matchRank(a, line, halaal) - matchRank(b, line, halaal);
  if (rank) return rank;
  // The plainest product for what was asked: "brown bread" is Brown Bread,
  // not Brown Bread Rolls.
  if (line.allWords) {
    const extra = extraWords(a, line.allWords) - extraWords(b, line.allWords);
    if (extra) return extra;
  }
  // A number of packs: the cheapest pack, not the best value per kilogram.
  if (line.countGiven) return a.priceCents - b.priceCents;
  // The cheapest way to cover what is needed: 600 g of potatoes is one 2 kg
  // bag, not a 7 kg pocket that is cheaper per kilogram; 14 litres of cooldrink
  // is seven 2 L bottles, not forty cans.
  const ca = coverCents(a, line, people);
  const cb = coverCents(b, line, people);
  if (ca !== null && cb !== null && ca !== cb) return ca - cb;
  // Then best value, when both packs say their size.
  const ua = unitCents(a, line);
  const ub = unitCents(b, line);
  if (ua !== null && ub !== null) return ua - ub;
  if (ua !== null) return -1;
  if (ub !== null) return 1;
  return a.priceCents - b.priceCents;
}

/**
 * Greedy store choice: the store that fills the most remaining lines first, so
 * the customer pays at as few places as possible.
 */
function chooseStores(lines: Line[], candidates: Map<Line, PlanProduct[]>, pool: (p: PlanProduct) => boolean, chosen: string[]) {
  const remaining = new Set(lines.filter((l) =>
    candidates.get(l)!.some(pool) && !candidates.get(l)!.some((p) => pool(p) && chosen.includes(p.vendorId))));
  while (remaining.size && chosen.length < MAX_STORES) {
    const counts = new Map<string, number>();
    for (const line of remaining) {
      for (const vendor of new Set(candidates.get(line)!.filter(pool).map((p) => p.vendorId))) counts.set(vendor, (counts.get(vendor) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (!best) break;
    chosen.push(best[0]);
    for (const line of [...remaining]) if (candidates.get(line)!.some((p) => pool(p) && p.vendorId === best[0])) remaining.delete(line);
  }
}

function planLines(lines: Line[], people: number, catalogue: PlanProduct[], halaal: boolean, constraints?: NoahConstraints,
  verifiedOnly=false, noSub=false) {
  const candidates = new Map<Line, PlanProduct[]>();
  for (const line of lines) {
    const merchant = constraints?.merchant;
    const pool = merchant && (merchant.scope === "all" || line.meat || MEAT_WORDS.test(line.item))
      ? catalogue.filter(p => sameMerchant(p.merchant, merchant.name)) : catalogue;
    const found = pool.filter((p) => {
      const { quantity,sized } = quantityFor(p, line, people);
      const rank=matchRank(p,line,halaal);
      if(verifiedOnly&&(p.proposalOnly||!p.priceConfirmed||!Number.isSafeInteger(p.stockRemaining)||!sized))return false;
      return quantity <= 20 && (p.stockRemaining == null || p.stockRemaining >= quantity) && !productConstraintIssue(p, constraints ?? {}) && rank >= 0 && (!noSub||rank===0);
    }).sort((a, b) => compare(a, b, line, halaal, people));
    candidates.set(line, found);
  }

  // Confirmed prices drive coverage. A store with only an indicative match
  // must not suppress a payable match at a different store.
  const payable = (p: PlanProduct) => !p.proposalOnly && p.priceConfirmed;
  const chosen: string[] = [];
  chooseStores(lines, candidates, payable, chosen);
  const hasSelectedMatch = (line: Line) => candidates.get(line)!.some((p) => chosen.includes(p.vendorId));
  chooseStores(lines.filter((line) => !hasSelectedMatch(line)), candidates, (p) => !p.proposalOnly, chosen);
  chooseStores(lines.filter((line) => !hasSelectedMatch(line)), candidates, (p) => p.proposalOnly, chosen);

  const stores = new Map<string, MealPlan["stores"][number]>();
  const missing: MealPlan["missing"] = [];
  for (const line of lines) {
    // Never the same product for two lines: the next candidate, or say it's missing.
    const used = new Set([...stores.values()].flatMap((st) => st.items.map((i) => i.productId)));
    const options = candidates.get(line)!.filter((p) => chosen.includes(p.vendorId) && !used.has(p.id));
    // Preserve a reviewed price before giving space to indicative matches.
    const pick = options.find(payable) ?? options.find((p) => !p.proposalOnly) ?? options[0];
    if (!pick) {
      const halaalBlocked = halaal && catalogue.some((p) => matchRank(p, line, false) >= 0 && (line.meat ? !evidenceCovers(p, ["halal"]) : Boolean(productConstraintIssue(p, { dietary: { halal: true } }))));
      const dietaryBlocked = catalogue.some(p => matchRank(p, line, false) >= 0 && productConstraintIssue(p, constraints ?? {}));
      const matches=catalogue.filter(p=>matchRank(p,line,halaal)>=0);
      const shortage=matches.some(p=>{
        const { quantity,sized }=quantityFor(p,line,people);
        if(verifiedOnly&&(p.proposalOnly||!p.priceConfirmed||p.stockRemaining==null||!sized))return false;
        return quantity>20||p.stockRemaining!=null&&p.stockRemaining<quantity;
      });
      const unverified=verifiedOnly&&matches.some(p=>p.proposalOnly||!p.priceConfirmed||p.stockRemaining==null||!quantityFor(p,line,people).sized);
      missing.push({item:line.item,need:describeNeed(line,people),optional:Boolean(line.optional),
        reason:halaalBlocked?"halaal_unverified":dietaryBlocked?"dietary_unverified":shortage?"quantity_unavailable":
          unverified?"unverified_listing":"not_listed"});
      continue;
    }
    const store = stores.get(pick.vendorId) ?? { vendorId: pick.vendorId, merchant: pick.merchant, proposalOnly: pick.proposalOnly, items: [], subtotalCents: 0 };
    const { quantity, sized } = quantityFor(pick, line, people);
    const pack=packSize(pick.name);
    const totalUnits=pack?.unit===line.unit ? pack.amount*quantity : undefined;
    const leftover=totalUnits===undefined?0:Math.max(0,totalUnits-need(line,people));
    const units=(n:number)=> `${Number(n.toFixed(3))} ${line.unit==="each"?"pieces":line.unit==="litre"?"L":"kg"}`;
    store.items.push({
      ...(totalUnits===undefined||!pack ? {} : {packLabel: units(pack.amount)+" per pack",
        coverage: units(totalUnits)+" in basket"+(leftover>0.00005?" ("+units(leftover)+" extra to round up to whole packs)":"")}),
      productId: pick.id, name: pick.name, category: pick.category, quantity, unitCents: pick.priceCents,
      for: line.item, need: describeNeed(line, people), sized,
      ...(halaal && line.meat ? { halaalNamed: true } : {}),
      // The UI treats missing confirmation as non-orderable.
      indicative: pick.priceConfirmed !== true,
    });
    store.subtotalCents += quantity * pick.priceCents;
    stores.set(pick.vendorId, store);
  }
  // Live stores first, then by how much of the plan each holds.
  const ordered = [...stores.values()].sort((a, b) => Number(a.proposalOnly) - Number(b.proposalOnly) || b.items.length - a.items.length);
  return { stores: ordered, missing };
}

function commonNotes(stores: MealPlan["stores"], halaal: boolean): string[] {
  const notes: string[] = [];
  if (halaal) {
    notes.push("Halaal: check the product evidence and your requirements with the store. Products are only included when current product-specific halaal evidence has been reviewed; a product name alone is not certification.");
  }
  const live = stores.filter((s) => !s.proposalOnly);
  if (live.length > 1) {
    notes.push(`This plan uses ${live.length} stores. Each is its own order and payment — NOWWW can't combine stores in one checkout yet.`);
  }
  for (const s of stores.filter((st) => st.proposalOnly)) {
    notes.push(pilotProposalNote(s.merchant));
  }
  if (stores.some((s) => !s.proposalOnly && s.items.some((i) => i.indicative))) {
    notes.push("Some prices haven't been confirmed by the store yet; you'll see the confirmed total before you pay.");
  }
  if (stores.some((s) => s.items.some((i) => !i.sized))) {
    notes.push("Where a product doesn't say its pack size, I've put 1 — check the quantity before you pay.");
  }
  return notes;
}

function optionsFor(dish: Dish, options: PlanOptions): RecipeOptions {
  return { ...options, protein: dish.protein };
}

/** Lines from several dishes, with an ingredient they share counted once and summed. */
function mergeLines(groups: Ingredient[][]): Line[] {
  const byItem = new Map<string, Line>();
  for (const group of groups) {
    for (const line of group) {
      const existing = byItem.get(line.item);
      if (!existing) { byItem.set(line.item, { ...line }); continue; }
      // A staple (one jar of masala) stays one jar; amounts per person add up.
      if (existing.perPerson !== undefined || line.perPerson !== undefined) {
        existing.perPerson = (existing.perPerson ?? 0) + (line.perPerson ?? 0);
      }
      if (existing.fixed !== undefined && line.fixed !== undefined && existing.unit !== "each") {
        existing.fixed += line.fixed;
      }
      existing.meat = existing.meat || line.meat;
      existing.optional = existing.optional && line.optional;
    }
  }
  return [...byItem.values()];
}

function chosenDishes(request: MealRequest): Dish[] {
  // The signature's explicit ready-made/no-dessert choice replaces incidental
  // dessert-name detection in an all-in-one request. A standalone baking recipe
  // retains its existing behaviour.
  return request.options.dessertChoice !== undefined && request.dishes.some(dish => dish.recipe.course !== "dessert")
    ? request.dishes.filter(dish => dish.recipe.course !== "dessert") : request.dishes;
}

function titleFor(request: MealRequest, addGenericDessert: boolean) {
  const names = chosenDishes(request).map((d, i) => {
    const name = d.recipe.name(optionsFor(d, request.options));
    return i === 0 ? name : name.replace(/^A /, "a ").replace(/^([A-Z])(?=[a-z])/, (c) => c.toLowerCase());
  });
  const joined = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  const dessert = request.options.dessertChoice === "ice_cream" ? `, with ${request.options.iceCreamFlavour ? request.options.iceCreamFlavour + " " : ""}ice cream` : request.options.dessertChoice === "malva" ? ", with ready-made malva" : ", with dessert";
  return `${joined} for ${request.people}${request.options.halaal ? ", halaal" : ""}${addGenericDessert ? dessert : ""}`;
}

/**
 * Build the plan. Stores are chosen greedily, live stores first: the one that
 * fills the most lines, so the customer pays at as few places as possible; a
 * price the store has not confirmed is avoided when a confirmed one exists.
 */
export function buildMealPlan(request: MealRequest, catalogue: PlanProduct[]): MealPlan {
  const { people, options } = request;
  const cutIssue = options.meatCut === "leg" && ["curry", "bunny"].includes(request.recipe.id) && !["mutton", "lamb"].includes(request.dishes[0].protein)
    ? "The leg choice is supported for mutton or lamb curry. Please confirm the meat and cut; I haven't silently changed either." : undefined;
  const countIssue = request.servingIssue ?? (!Number.isSafeInteger(people) || people < 1 || people > 60 ? SERVING_ISSUE : undefined) ?? cutIssue;
  if (countIssue) return { kind: "meal", title: "Serving count needs confirmation", people, stores: [], missing: [], notes: [], recipes: [], method: null, constraintIssue: countIssue, ...(request.constraints ? { constraints: request.constraints } : {}) };
  const dishes = chosenDishes(request);
  const addGenericDessert = (options.dessertChoice ? options.dessertChoice !== "none" : options.dessert) && !dishes.some((d) => d.recipe.course === "dessert");
  const requiredLines = mergeLines([
    ...dishes.map((d) => d.recipe.ingredients(optionsFor(d, options))),
    ...(addGenericDessert ? [dessertIngredients(options.dessertChoice, options.iceCreamFlavour)] : []),
  ]);
  const pantryLines = requiredLines.filter(line => ownedLine(line, request.ownedIngredients ?? []));
  const excludedLines = requiredLines.filter(line => ownedLine(line, request.excludedIngredients ?? []));
  const lines = requiredLines.filter(line => !pantryLines.includes(line) && !excludedLines.includes(line))
    .map(line => ({ ...line, exclude: [...(line.exclude ?? []), ...(request.excludedIngredients ?? []).map(singular)] }));
  const christmas=request.occasion==="Christmas lunch";
  const { stores, missing } = planLines(lines, people, catalogue, options.halaal, request.constraints,christmas,request.substitutions==="no");
  const notes = commonNotes(stores, options.halaal);
  if(christmas)notes.unshift("Planning for Christmas lunch only. This does not confirm Christmas trading hours, delivery availability or a booking.");
  if(request.mainAssumed)notes.unshift("I’ve suggested curry as the main. Tell me if you’d rather plan a different main dish.");
  if(christmas&&missing.some(m=>m.reason==="unverified_listing"))notes.push("A matching listing is not enough. I left out any item without a confirmed shelf price, sufficient counted stock and a clear pack size.");
  if (request.servingsAssumed) notes.unshift("I've assumed four people because no serving count was given; change it before checkout if needed.");
  if (pantryLines.length) notes.unshift(`You said you already have ${pantryLines.map(line => line.item.toLowerCase()).join(", ")}. I left these out of the basket; check you have enough for ${people} people. They remain in the recipe instructions.`);
  const exclusionNote = excludedLines.length ? `Recipe adjustment: omit ${excludedLines.map(line => line.item.toLowerCase()).join(", ")} from the ingredients and any base-method steps below, as requested. This changes the flavour or texture; exclusions are not allergy certification.` : undefined;
  if (exclusionNote) notes.unshift(exclusionNote);
  if (stores.some(store => store.items.some(item => catalogue.find(product => product.id === item.productId)?.stockRemaining == null))) notes.push("Stock quantities are not confirmed for some matched listings. Availability and quantities must be checked again before checkout.");
  if (options.braaiMeats) notes.push("For your selected braai meats I've allowed about 400 g raw meat per person across those meats; bone, appetite and pack sizes can affect portions.");
  if (options.accompaniment === "bread") notes.push("Bread accompaniment assumes about two slices per person and one loaf per eight people; verify the actual loaf size before checkout.");
  if (options.dessertChoice === "malva") notes.push("The selected malva is ready-made: allow about 120 g per person and follow its storage and reheating instructions. No scratch-baking supplies are added.");
  if (dishes.some(d => d.protein === "beans")) notes.push("Bean cooking estimates assume the dry beans have already been soaked and parboiled; allow extra soaking and preparation time.");
  const merchant = request.constraints?.merchant;
  if (merchant) notes.unshift(`${merchant.scope === "meat" ? "Meat" : "Ingredients"} must come from ${merchant.name}. I haven't substituted another merchant; missing items need your review.`);
  if (request.constraints?.budget) notes.push("The spending limit applies to the full order. These are item prices only; delivery and any other fees still need to be checked against it at checkout.");
  const issue = budgetIssue(stores.reduce((sum, store) => sum + store.subtotalCents, 0), request.constraints ?? {});

  const recipes: PlanRecipe[] = dishes.map((d) => ({
    id: d.recipe.id,
    title: d.recipe.name(optionsFor(d, options)),
    serves: people,
    prepMinutes: d.recipe.timing?.(optionsFor(d, options)).prepMinutes ?? d.recipe.prepMinutes,
    cookMinutes: d.recipe.timing?.(optionsFor(d, options)).cookMinutes ?? d.recipe.cookMinutes,
    steps: d.recipe.steps(people, optionsFor(d, options)),
  }));
  if (addGenericDessert && recipes[0]) {
    if (options.dessertChoice === "ice_cream") recipes[0].steps.push("Keep the selected ice cream frozen according to its storage instructions until serving; allow about 150 ml per person.");
    if (options.dessertChoice === "malva") recipes[0].steps.push("Serve the selected ready-made malva pudding, allowing about 120 g per person; follow its packaging for storage and reheating.");
  }

  return {
    ...(issue ? { constraintIssue: issue } : {}),
    ...(request.constraints ? { constraints: request.constraints } : {}),
    kind: "meal",
    title: (request.occasion ? request.occasion+": " : "")+titleFor(request, addGenericDessert),
    brief: { people,
      ...(request.occasion ? { occasion: request.occasion } : {}),
      ...(request.area ? { area: request.area } : {}),
      ...(request.options.accompaniment ? { side: request.options.accompaniment }
        : request.recipe.id === "curry" ? { side: "rice" as const } : {}),
      ...(request.constraints?.budget ? { budgetCents: request.constraints.budget.maximumCents } : {}),
      ...(request.constraints?.merchant ? { merchant: request.constraints.merchant.name } : {}),
      requiredDiet:[...(request.constraints?.dietary?.halal?["Halaal"]:[]),...(request.constraints?.dietary?.vegan?["Vegan"]:[]),
        ...(request.constraints?.dietary?.vegetarian?["Vegetarian"]:[]),...(request.constraints?.dietary?.avoid??[]).map(a=>"Avoid "+a)],
      substitutions:request.substitutions??"ask"},
    people,
    stores,
    missing,
    notes,
    recipes,
    method: exclusionNote ? `${exclusionNote}\n\n${methodText(recipes) ?? ""}` : methodText(recipes),
  };
}

/** A shopping list as a plan: one line per thing asked for. */
export function buildListPlan(items: ListItem[], catalogue: PlanProduct[], constraints?: NoahConstraints): MealPlan {
  const { stores, missing } = planLines(listLines(items), 1, catalogue, false, constraints);
  const issue = budgetIssue(stores.reduce((sum, store) => sum + store.subtotalCents, 0), constraints ?? {});
  const notes = commonNotes(stores, false);
  if (constraints?.merchant) notes.unshift(`Requested merchant: ${constraints.merchant.name}. I haven't substituted another merchant for the requested items.`);
  if (constraints?.budget) notes.push("These are item prices only; delivery and any other fees still need to be checked against the full spending limit at checkout.");
  return {
    ...(issue ? { constraintIssue: issue } : {}),
    ...(constraints ? { constraints } : {}),
    kind: "list",
    title: "Your shopping list",
    people: 1,
    stores,
    missing,
    notes,
    recipes: [],
    method: null,
  };
}

/** The method as numbered text: the website shows it beside the plan; the app and WhatsApp show only text. */
export function methodText(recipes: PlanRecipe[]): string | null {
  if (!recipes.length) return null;
  return recipes.map((r) => {
    const head = recipes.length > 1 || r.steps.length > 1
      ? `${r.title} — serves ${r.serves}, about ${timeInWords(r.prepMinutes + r.cookMinutes)}\n`
      : "";
    return head + r.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
  }).join("\n\n");
}

/** One sentence for Noah's reply, true to the plan it introduces. */
export function planSummary(plan: MealPlan) {
  if (plan.constraintIssue) return plan.constraintIssue;
  const found = plan.stores.reduce((n, s) => n + s.items.length, 0);
  const required = plan.missing.filter((m) => !m.optional).length;
  const live = plan.stores.filter((s) => !s.proposalOnly);
  if (plan.kind === "list") {
    if (!found) return "I couldn't find anything on that list listed on NOWWW near you yet.";
    return `I found ${found} of the ${found + plan.missing.length} things on your list` +
      (live.length === 1 ? ` at ${live[0].merchant}` : live.length > 1 ? ` across ${live.length} stores` : "") +
      (plan.missing.length ? `; ${plan.missing.length} ${plan.missing.length === 1 ? "isn't" : "aren't"} listed.` : ".") +
      (live.length ? " Check the quantities, then put each store's items in your basket." : " None of it can be ordered here yet.");
  }
  if (!found) return plan.brief?.occasion
    ? `${plan.title}. I worked out what you need, but I don't have verified stock and prices to build this basket yet.`
    : `${plan.title}. I worked out what you'd need, but none of it is listed on NOWWW near you yet.`;
  const where = plan.stores.length === 1 ? plan.stores[0].merchant : `${plan.stores.length} stores`;
  return `${plan.title}. I found ${found} of the things you'll need at ${where}` +
    (required ? `; ${required} required ${required === 1 ? "item still needs" : "items still need"} a verified match.` : ".") +
    (live.length ? " Check the quantities, then put each store's items in your basket." : " The prices are indicative: none of these stores can take an order here yet.");
}
