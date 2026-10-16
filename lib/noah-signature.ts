import { mealPantryIngredients, readMealFollowUp, readMealRequest, readShoppingList, type MealRequest } from "./meal-plans";
import { noahConstraintsFromTurns } from "./noah-constraints";
import { readIceCreamFlavour } from "./recipes";

/** Bounded, replayable customer choices. No model may certify or commit a purchase. */
export type SignatureTurn = {
  request: MealRequest;
  needsClarification: boolean;
  questions: string[];
  reply: string;
};
const SIGNATURE = /\beverything\b|\bbest\b.*\bcurry\b|\bsunday lunch\b/i;
const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 };

function count(text: string) {
  const match = /\b(?:for|serves?|feeding)\s+(\d+(?:\.\d+)?|[a-z]+)\b|\b(\d+(?:\.\d+)?|[a-z]+)\s+(?:people|guests|adults|of us)\b|^\s*(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(?:[,.;]|$)/.exec(text);
  const value = match?.slice(1).find(Boolean);
  return value ? COUNTS[value] ?? (/^\d/.test(value) ? Number(value) : undefined) : undefined;
}

/** Personality stays outside quantity, catalogue, dietary and payment decisions. */
function signatureQuestionGreeting(request: MealRequest, firstTurn: boolean, sideJustChosen: boolean): string {
  if (request.servingIssue) return "";
  if (request.constraints?.dietary && Object.keys(request.constraints?.dietary).length) return "Let's get the details right. ";
  if (request.recipe.id === "braai") return firstTurn
    ? "Let's sort the shopping before everyone appoints themselves braai master. "
    : "Thanks — ";
  if (firstTurn) return "A proper curry? Now we're talking. ";
  if (!sideJustChosen) return "Thanks — ";
  if (request.options.accompaniment === "bunny") return "Bunny chow it is — the bowl is edible. Excellent planning. ";
  if (request.options.accompaniment === "bread") return "Bread it is. Gravy shouldn't go to waste. ";
  if (request.options.accompaniment === "rice") return "Rice it is — ideal for catching every last bit of gravy. ";
  return "Let's get the last few details right. ";
}

/** A friendly handoff must not make an incomplete basket sound complete. */
export function signaturePlanGreeting(request: MealRequest, complete: boolean): string {
  if (!complete) return "Here's what I could match, and what's still needed. ";
  if (request.constraints?.dietary && Object.keys(request.constraints?.dietary).length) return "Here's your meal plan to review. ";
  return request.recipe.id === "braai"
    ? "Here's your braai plan — you're in charge of the fire, I've handled the shopping maths. "
    : "Your curry plan is ready to review — shopping maths handled, compliments reserved for the cook. ";
}

/** Broad meal intents ask only unanswered, material questions; explicit plans keep their existing path. */
export function signatureMealTurn(message: string, history: string[]): SignatureTurn | null {
  let request: MealRequest | null = null;
  let signature = false, sideChosen = false, cutChosen = false, dessertChosen = false, meatsChosen = false, sidesChosen = false;
  const turns = [...history, message].slice(-7);
  for (let i = 0; i < turns.length; i++) {
    const words = turns[i], text = words.toLowerCase().replace(/[’']/g, "'");
    const direct = readMealRequest(words);
    if (direct && ["curry", "braai"].includes(direct.recipe.id)) {
      // A new broad intent begins a new meal; direct adjustments naming the same
      // dish without a new list cue retain prior customer choices.
      if (!request || SIGNATURE.test(words) || /^(?:get me|plan|make|i want|i need)\b/i.test(words)) {
        request = direct; signature = SIGNATURE.test(words);
        sideChosen = cutChosen = dessertChosen = meatsChosen = sidesChosen = false;
      } else request = { ...(request as MealRequest), people: direct.servingsAssumed ? request.people : direct.people,
        servingsAssumed: direct.servingsAssumed ? request.servingsAssumed : false };
    } else if (direct || request && readShoppingList(words)) {
      request = null; signature = false;
    } else if (request) {
      const adjusted = readMealFollowUp(words, turns.slice(0, i));
      if (adjusted) request = { ...(request as MealRequest), constraints: adjusted.constraints, ownedIngredients: adjusted.ownedIngredients, excludedIngredients: adjusted.excludedIngredients,
        people: adjusted.people, servingsAssumed: adjusted.servingsAssumed, servingIssue: adjusted.servingIssue };
      // Unrelated service intents cannot inherit a meal's pending questions.
      if (/\b(?:ride|taxi|parcel|courier|weather)\b/.test(text)) { request = null; signature = false; }
    }
    if (!request) continue;
    request.ownedIngredients = [...new Set([...(request.ownedIngredients ?? []), ...mealPantryIngredients(words)])];
    const uncertainCount = /\b(?:for|serves?|feeding)\s+\d+\s*(?:or|to|[-–/])\s*\d+\b/.test(text);
    const people = uncertainCount ? undefined : count(text);
    if (uncertainCount) request.servingIssue = "Please confirm one serving count, rather than a range or alternatives.";
    if (people !== undefined) {
      request.people = people; request.servingsAssumed = false;
      request.servingIssue = !Number.isSafeInteger(people) || people < 1 || people > 60
        ? "How many people should I plan for? Please use a whole number from 1 to 60." : undefined;
    }
    // An unresolved alternative is a question, not authority to select the first word.
    const alternative = /\b(?:or|maybe|not sure)\b/.test(text);
    if (!alternative && !/\b(?:no|without|not)\s+(?:rice|bread|bunny)/.test(text)) {
      if (/\bbunny(?: chow)?\b/.test(text)) { request.options.accompaniment = "bunny"; sideChosen = true; }
      else if (/\brice\b/.test(text)) { request.options.accompaniment = "rice"; sideChosen = true; }
      else if (/\bbread\b/.test(text)) { request.options.accompaniment = "bread"; sideChosen = true; }
    }
    if (!alternative) {
      if (/\bleg\b/.test(text) && !/\b(?:no|not|without)\s+(?:a\s+)?leg\b/.test(text)) { request.options.meatCut = "leg"; cutChosen = true; }
      else if (/\bcurry (?:pieces|cuts)\b|\bon.the.bone\b/.test(text)) { request.options.meatCut = "curry_pieces"; cutChosen = true; }
      if (/\bno dessert\b|\bwithout dessert\b|\bskip (?:dessert|pudding)\b/.test(text)) { request.options.dessertChoice = "none"; request.options.dessert = false; dessertChosen = true; }
      else if (/\bice[ -]?cream\b/.test(text)) { request.options.dessertChoice = "ice_cream"; request.options.dessert = true; dessertChosen = true;
        const flavour = readIceCreamFlavour(text); if (flavour) request.options.iceCreamFlavour = flavour;
      }
      else if (/\bmalva\b/.test(text)) { request.options.dessertChoice = "malva"; request.options.dessert = true; dessertChosen = true; }
      else if (/\b(?:yes|with|add|and) (?:a )?dessert\b/.test(text)) { request.options.dessertChoice = "ice_cream"; request.options.dessert = true; dessertChosen = true; }
    }
    if (request.recipe.id === "braai" && !alternative) {
      const positive = text.replace(/\b(?:no|without|not|skip)\s+(?:any\s+)?(?:boerewors|wors|mutton chops|lamb chops|chicken|steak|pap|rolls|potato salad|green salad|chakalaka)\b/g, "");
      const meats: NonNullable<MealRequest["options"]["braaiMeats"]> = [];
      if (/\b(?:boerewors|wors)\b/.test(positive)) meats.push("boerewors");
      if (/\bmutton chops\b/.test(positive)) meats.push("mutton_chops");
      if (/\blamb chops\b/.test(positive)) meats.push("lamb_chops");
      if (/\bchicken\b/.test(positive)) meats.push("chicken");
      if (/\bsteak\b/.test(positive)) meats.push("steak");
      if (meats.length) { request.options.braaiMeats = meats; meatsChosen = true; }
      if (/\b(?:classic|usual|mixed|mix)\b/.test(text)) { request.options.braaiMeats = ["boerewors", "lamb_chops", "chicken"]; meatsChosen = true; }
      const sides: NonNullable<MealRequest["options"]["braaiSides"]> = [];
      if (/\bpap\b/.test(positive)) sides.push("pap");
      if (/\brolls\b/.test(positive)) sides.push("rolls");
      if (/\bpotato salad\b/.test(positive)) sides.push("potato_salad");
      if (/\bgreen salad\b/.test(positive)) sides.push("green_salad");
      if (/\bchakalaka\b/.test(positive)) sides.push("chakalaka");
      if (sides.length) { request.options.braaiSides = sides; sidesChosen = true; }
      if (/\b(?:all|usual|classic) (?:the )?sides\b/.test(text)) { request.options.braaiSides = ["pap", "rolls", "potato_salad", "green_salad", "chakalaka"]; sidesChosen = true; }
    }
  }
  if (!request || !signature) return null;
  request.constraints = noahConstraintsFromTurns(turns);
  request.options.halaal = request.constraints?.dietary?.halal === true;
  request.wantsMethod = true;
  // A supplied serving count, side and spending limit are enough for a
  // reversible draft. Cut and dessert preferences can be edited after review.
  const completeMealGoal = !request.servingsAssumed && sideChosen && Boolean(request.constraints.budget);
  const questions: string[] = [];
  if (request.servingIssue) questions.push(request.servingIssue);
  else if (request.servingsAssumed) questions.push("How many people are we feeding?");
  if (request.recipe.id === "curry") {
    if (!sideChosen) questions.push("Would you like rice, bread, or bunny chow?");
    if (!completeMealGoal && !questions.length && !cutChosen && ["mutton", "lamb"].includes(request.options.protein)) questions.push("Curry pieces on the bone, or a leg cut into cubes?");
  } else {
    if (!meatsChosen) questions.push("Which meats would you enjoy — boerewors, chops, chicken or steak? A classic mix is fine too.");
    if (!questions.length && !sidesChosen) questions.push("Which sides: pap and chakalaka, rolls, potato salad or green salad?");
  }
  if (!completeMealGoal && questions.length < 2 && !dessertChosen && !request.servingsAssumed) questions.push("Shall we finish with ice cream or malva pudding, or skip dessert?");
  // One meaningful question at a time. Customers may volunteer several choices;
  // replay preserves those so answered questions are never asked again.
  const limited = questions.slice(0, 1);
  return { request, questions: limited, needsClarification: limited.length > 0,
    reply: limited.length ? `${signatureQuestionGreeting(request, request.servingsAssumed || SIGNATURE.test(message), sideChosen && /\b(rice|bread|bunny)\b/i.test(message))}${request.constraints.budget ? `I'll keep your ${request.constraints.budget.inclusive ? "maximum" : "under"} R${(request.constraints.budget.maximumCents / 100).toFixed(2)} budget in view; the ingredients and fees still need checking. ` : ""}${limited.join(" ")}`
      : `Lovely — I'll plan for ${request.people}, with the choices you've made. I'll include the ingredients, pack quantities and cooking steps, and flag anything missing before you review the basket.` };
}

/** Medicine forms and packs require literal customer selection, never a dose inference. */
function medicineContext(message: string, history: string[]) {
  const turns = [...history, message];
  let original = -1;
  for (let i = 0; i < turns.length; i++) if (readShoppingList(turns[i])) original = i;
  if (original < 0 || !/\b(?:panadas|panado|gaviscon)\b/i.test(turns[original])) return null;
  if (original !== turns.length - 1 && (!/\b(?:panado|gaviscon)\b/i.test(message) || /\b(?:no|not|without|skip)\b/i.test(message))) return null;
  const source = turns[original];
  const confirmations = turns.slice(original).filter(turn => !/\b(?:no|not|without|skip)\s+(?:panado|gaviscon)\b/i.test(turn)).join("; ");
  const panado = /\bpanado\s+(?:tablets?\s+)?(\d{1,3})\s*(?:tablets?|pack)\b/i.exec(confirmations);
  const liquid = /\bgaviscon\s+(?:(?:oral suspension|liquid)\s+)?(\d{2,4})\s*ml\s*(?:oral suspension|liquid)\b/i.exec(confirmations)
    ?? /\bgaviscon\s+(?:oral suspension|liquid)\s+(\d{2,4})\s*ml\b/i.exec(confirmations);
  const tablets = /\bgaviscon\s+(?:tablets?\s+)?(\d{1,3})\s*(?:tablets?|pack)\b/i.exec(confirmations);
  return { source, panado: panado?.[1], gaviscon: liquid ? `Gaviscon oral suspension ${liquid[1]}ml` : tablets ? `Gaviscon ${tablets[1]} tablets` : undefined,
    needsPanado: /\b(?:panadas|panado)\b/i.test(source), needsGaviscon: /\bgaviscon\b/i.test(source) };
}
export function freshStopListClarification(message: string, history: string[]): string | null {
  const context = medicineContext(message, history);
  if (!context) return null;
  const questions: string[] = [];
  if (context.needsPanado && !context.panado) questions.push("By ‘panadas’, do you mean Panado tablets? Please confirm the product and pack size.");
  if (context.needsGaviscon && !context.gaviscon) questions.push("Which Gaviscon form and pack size would you like — oral suspension or tablets?");
  return questions.length ? `${questions.join(" ")} I haven't added a medicine or suggested a dose.` : null;
}
export function resolvedShoppingMessage(message: string, history: string[]): string {
  const context = medicineContext(message, history);
  if (context && (!context.needsPanado || context.panado) && (!context.needsGaviscon || context.gaviscon)) {
    let source = context.source;
    if (context.needsPanado) source = source.replace(/\b(?:panadas|panado)(?:\s+(?:tablets?\s+)?\d{1,3}\s*(?:tablets?|pack))?\b/gi, `Panado ${context.panado} tablets`);
    if (context.needsGaviscon) source = source.replace(/\bgaviscon(?:\s+(?:oral suspension|liquid))?(?:\s+\d{1,4}\s*(?:ml|tablets?|pack))?(?:\s+(?:oral suspension|liquid))?\b/gi, context.gaviscon!);
    return canonicalShoppingNames(source);
  }
  return canonicalShoppingNames(message);
}

/** Exact brand aliases, never a different flavour, medicine, or merchant. */
function canonicalShoppingNames(message: string): string {
  return message.replace(/\bvanilla\s+h[aä]agen[ -]?dazs\b|\bh[aä]agen[ -]?dazs\s+vanilla\b/gi, "Haagen Dazs vanilla ice cream");
}
