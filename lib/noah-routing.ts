import { readMealFollowUp, readMealRequest, type PlanProduct } from "@/lib/meal-plans";
import { MEAT_WORDS, noahConstraintsFromTurns, readNoahConstraints, sameMerchant } from "@/lib/noah-constraints";

export type NoahRouteKind = "cook" | "ready" | "discovery";
const normalise = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "").replace(/[–—-]/g, " ").replace(/\s+/g, " ");
const foodLovers = (product: PlanProduct) => /\bfood\s*lovers?\b/.test(normalise(product.merchant));
const freshStop = (product: PlanProduct) => /\bfresh\s*stop\b/.test(normalise(product.merchant));
const nagiahs = (product: PlanProduct) => /\bnagiahs?\b/.test(normalise(`${product.name} ${product.merchant}`));
const chicken = (product: PlanProduct) => /\bchicken\b/.test(normalise(product.name));
const subbrand = (product: PlanProduct) => /\bgrill\s*to\s*go\b|\bcrispy\s*chicken\b/.test(normalise(product.name));

/** Stock cubes/flavoured snacks are not a raw-meat counter listing. */
function meatListing(product: PlanProduct): boolean {
  return MEAT_WORDS.test(product.name) && !/\b(stock|spice|seasoning|flavou?red?|soup|sauce|noodles?|crisps?|chips?|puffs?|paste)\b/.test(normalise(product.name));
}
/** A preferred merchant cannot turn a prepared meal into raw recipe meat. */
function cookingIngredient(product: PlanProduct): boolean {
  return !meatListing(product) || !(/\b(cooked|ready|prepared|grilled|fried|roast|roasted|rotisserie)\b/.test(normalise(product.name)) ||
    subbrand(product) || (product as PlanProduct & { servedHot?: boolean }).servedHot === true);
}
function readyChicken(product: PlanProduct): boolean {
  const name = normalise(product.name);
  if (!chicken(product) || /\b(raw|uncooked|frozen|marinated|braai pack|curry cuts|spice|seasoning|stock|flour|crumbs?|coating)\b/.test(name)) return false;
  return /\b(cooked|roast|roasted|rotisserie|grilled|fried|crispy|takeaway|ready to eat)\b/.test(name) || subbrand(product) ||
    (product as PlanProduct & { servedHot?: boolean }).servedHot === true;
}
function fullChicken(product: PlanProduct): boolean {
  const name = normalise(product.name);
  return readyChicken(product) && /\b(full|whole)\b/.test(name) && !/\b(bucket|pieces?|portions?|quarters?|half|halves|burger|strips?|nuggets?|wings?)\b/.test(name);
}
const asksFullChicken = (message: string) => /\b(?:full|whole)\s+(?:(?:cooked|roast|roasted|rotisserie|grilled|fried)\s+)?chicken\b|\bchicken\s+(?:full|whole)\b/.test(normalise(message));
const readyRequest = (message: string) => /\bchicken\b/.test(normalise(message)) &&
  !/\b(raw|uncooked|frozen)\b/.test(normalise(message)) &&
  (asksFullChicken(message) || /\b(cooked|roast|roasted|rotisserie|grilled|fried|crispy|takeaway|ready to eat|grill to go)\b/.test(normalise(message)));

/**
 * Pilot culinary routing changes the candidate pool, never catalogue facts.
 * Names are routing signals, not branch stock, halal certification, a supplier
 * contract or serviceability proof. All original objects/prices/IDs survive.
 * A selected current kind avoids inheriting a meal from an unrelated turn.
 */
export function routedCatalogue<T extends PlanProduct>(message: string, history: string[], catalogue: T[], selectedKind?: NoahRouteKind): { catalogue: T[]; notes: string[]; clarification?: string } {
  const currentMeal = readMealRequest(message);
  const followUp = currentMeal ? null : readMealFollowUp(message, history);
  const meal = currentMeal ?? followUp;
  const explicitCook = /\b(ingredients?|cook|cooking|make|preparing|recipe)\b/i.test(message);
  const kind = selectedKind ?? (explicitCook ? "cook" : readyRequest(message) ? "ready" : meal ? "cook" : "discovery");
  if (kind === "discovery") return { catalogue, notes: [] };

  const explicit = readNoahConstraints(message).merchant ?? (kind === "cook" && (followUp || selectedKind === "cook") && !currentMeal ? noahConstraintsFromTurns([...history, message]).merchant : undefined);
  const named = explicit ? catalogue.filter(product => sameMerchant(product.merchant, explicit.name)) : [];
  const needsMeat = MEAT_WORDS.test(message) || meal?.dishes.some(dish => dish.protein !== "beans");
  const notes: string[] = ["Routing uses existing catalogue labels only; brand names do not verify stock, halal status, prices, merchant authorisation or delivery coverage."];
  if (explicit?.scope === "all") {
    const pool = kind === "ready" ? named.filter(product => !chicken(product) || (asksFullChicken(message) ? fullChicken(product) : readyChicken(product))) : named.filter(cookingIngredient);
    const missingMeat = kind === "cook" && needsMeat && !pool.some(meatListing);
    return { catalogue: pool, notes: [...notes, `Your required merchant, ${explicit.name}, is retained without an automatic substitute.`],
      ...(missingMeat ? { clarification: `I couldn't find raw recipe meat from ${explicit.name} in the catalogue. I haven't used a cooked or prepared meal as a raw ingredient or substituted another merchant.` }
        : !pool.length || kind === "ready" && !pool.some(product => chicken(product)) ? { clarification: `I couldn't find the requested selection from ${explicit.name} in the catalogue. I haven't substituted another merchant or a raw chicken.` } : {}) };
  }

  if (kind === "cook") {
    const pool = catalogue.filter(product => meatListing(product)
      ? cookingIngredient(product) &&
        (explicit?.scope === "meat" ? sameMerchant(product.merchant, explicit.name) : foodLovers(product) && nagiahs(product))
      : foodLovers(product));
    notes.push("Cooking ingredients are limited to Food Lover's catalogue listings. Meat is limited to listings explicitly labelled Nagiah's within Food Lover's; no claim is made about every branch.");
    if (explicit?.scope === "meat") notes.push(`Your required meat merchant, ${explicit.name}, overrides the default meat route; other ingredients retain the Food Lover's route.`);
    const missingStore = !pool.length;
    const missingMeat = needsMeat && !pool.some(product => meatListing(product));
    return { catalogue: pool, notes, ...(missingStore || missingMeat ? { clarification: missingStore
      ? "No catalogue listings meet this cooking route. I haven't invented Food Lover's stock or substituted another store."
      : "No meat listing meets the required counter or merchant route. I haven't assumed that this Food Lover's branch stocks Nagiah's meat or substituted another supplier." } : {}) };
  }

  // Convenience/pharmacy and other non-chicken lines remain in the same
  // FreshStop pool. A whole bird cannot silently become a fried-pieces bucket.
  const full = asksFullChicken(message);
  const pool = catalogue.filter(product => freshStop(product) && (!chicken(product) || (full ? fullChicken(product) : readyChicken(product))));
  pool.sort((a, b) => Number(subbrand(b)) - Number(subbrand(a)));
  notes.push("Prepared chicken is limited to eligible FreshStop listings, with Grill to Go/Crispy Chicken labels preferred when they are actually present. Other FreshStop convenience and pharmacy listings remain available.");
  return { catalogue: pool, notes, ...(!pool.some(product => chicken(product)) ? { clarification: full
    ? "I couldn't find a ready-cooked full chicken in the FreshStop catalogue. I haven't substituted raw chicken, a half chicken or a fried-pieces bucket."
    : "I couldn't find ready-cooked chicken in the FreshStop catalogue. I haven't treated raw chicken as a prepared meal." } : {}) };
}
