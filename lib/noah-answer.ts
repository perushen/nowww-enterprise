import { commerceCatalogue } from "@/lib/agent-commerce";
import { placeQuery, proposeFromCatalogue } from "@/lib/ai/noah";
import { buildListPlan, buildMealPlan, planSummary, readMealFollowUp, readMealRequest, readShoppingList } from "@/lib/meal-plans";
import { productConstraintIssue } from "@/lib/product-evidence";
import { recipeNames } from "@/lib/recipes";
import { keywordMatches } from "@/lib/noah-search";
import { parseRideIntent } from "@/lib/ride/intent";
import { budgetIssue, fitsNoahBudget, MEAT_WORDS, noahConstraintsFromTurns, sameMerchant, withoutConstraintClauses } from "@/lib/noah-constraints";
import { freshStopListClarification, resolvedShoppingMessage, signatureMealTurn, signaturePlanGreeting } from "@/lib/noah-signature";
import { profileConstraintDefaults, type CustomerProfile } from "@/lib/noah-customer-profile";
import { routedCatalogue } from "@/lib/noah-routing";

/**
 * Noah's answer to one request, from the catalogue.
 *
 * Moved here out of the web route so that every channel Noah speaks on gives
 * the same answer. The website and WhatsApp must not drift apart: the rules
 * about what Noah may offer -- real products only, our prices, no guesses about
 * allergens, never an order created by a sentence -- are the product, and a
 * second copy of them is a second place for one to be forgotten.
 *
 * It does not check for danger. Every caller does that first, on the raw
 * message, before this runs, because somebody in trouble must not wait on a
 * catalogue or a model.
 */

/**
 * The labels that go with a knowledge answer, worded here rather than by the
 * model, so the limits are always said the same way and cannot be talked out
 * of (directive §6: what Noah knows, apart from what NOWWW has).
 */
export const KNOWLEDGE_NOTE = "From Noah’s general knowledge — not a NOWWW listing, and not checked on the web.";
export const LIVE_INFO_NOTE = "I can’t check live information like the weather, news, traffic or today’s prices elsewhere, so I won’t guess it.";

/** A question for general knowledge or live information, as opposed to something to find or book. */
const GENERAL_QUESTION = /^(what|what's|whats|how|why|who|when|tell me|explain|can you tell|do you know)\b|\b(recipe|joke|meaning of|history of)\b/i;
const LIVE_QUESTION = /\b(weather|forecast|rain|news|traffic|load ?shedding|exchange rate|score|results?)\b/i;
/** Asked how to cook something: answered with the dishes Noah can plan, not "I couldn't find a product". */
const RECIPE_QUESTION = /\b(recipes?|how (?:do|to|can|would|should) (?:i |we |you )?(?:make|cook|prepare|bake))\b/i;

async function catalogueAnswer(input: {
  message: string;
  /** The customer's own earlier messages, oldest first. */
  history: string[];
  /** The town the customer is shopping in. An area, never coordinates. */
  area?: string;
  /**
   * Where the answer will be read. Only the sentence introducing a list of
   * products differs: the website has a basket beside it, WhatsApp has a link.
   */
  channel?: "web" | "whatsapp";
  profile?: CustomerProfile;
}) {
  const { message, history, area, channel = "web" } = input;
  const context = [...history, message].join(" ");
  const constraints = profileConstraintDefaults(input.profile, noahConstraintsFromTurns([...history, message]));
  const actions = [];
  const signature = signatureMealTurn(message, history);
  const medicineQuestion = freshStopListClarification(message, history);
  if (signature?.needsClarification || medicineQuestion) return {
    reply: (medicineQuestion ?? signature!.reply) + (input.profile?.enabled && input.profile.answers.household && /how many|people|serving/i.test(signature?.reply ?? "") ? ` Your usual household is ${input.profile.answers.household}; shall we use that today?` : ""),
    products: [], actions: [], agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
    model: "meal-choices", needsClarification: true, catalogueAvailable: false,
  };
  // Without the model, the sentence is still split into places where it cleanly
  // can be, and anything still carrying a time is dropped rather than put in an
  // address box.
  const rideGuess = parseRideIntent(message);
  if (/ride|taxi|airport|lift/i.test(message)) actions.push({ type: "RIDE", title: "Plan your ride", notes: "Set pickup and destination to explore your route.", pickupQuery: placeQuery(rideGuess?.pickup), destinationQuery: placeQuery(rideGuess?.destination), createBooking: false });
  if (/parcel|courier|deliver a package/i.test(message)) actions.push({ type: "DELIVERY", title: "Plan a parcel delivery", notes: "Parcel pricing and dispatch need to be arranged separately.", createBooking: false });
  try {
    const sourceCatalogue = await commerceCatalogue();
    const route = process.env.NOWWW_PILOT_MERCHANT_SCOPE === "all" ? { catalogue: sourceCatalogue, notes: [] }
      : routedCatalogue(resolvedShoppingMessage(message, history), history, sourceCatalogue, signature ? "cook" : undefined);
    const catalogue = route.catalogue;

    // A meal Noah knows how to plan -- "a braai for 10, halaal, with dessert",
    // "mutton bunnies for 4" -- is planned from the recipe and the catalogue,
    // not left to a model: the quantities, the halaal rule and every product
    // are then the same every time, and checked by tests.
    // "Actually make it for 10" changes the meal just asked about.
    const meal = signature?.request ?? readMealRequest(message) ?? readMealFollowUp(message, history);
    if (meal) {
      meal.constraints = constraints;
      meal.options.halaal = meal.options.halaal || constraints.dietary?.halal === true;
      const plan = buildMealPlan(meal, catalogue);
      plan.notes.push(...route.notes);
      const saved = input.profile?.enabled ? input.profile.answers : {};
      if (saved?.budget && !noahConstraintsFromTurns([...history, message]).budget) plan.notes.push(`Using your saved maximum basket budget of R${saved.budget}. Delivery fees may be extra; change your budget anytime.`);
      if (saved?.diet && saved.diet !== "no_preference") plan.notes.push(`Your saved dietary preference is ${saved.diet}; actual suitability still requires product evidence. Today's explicit requirements take priority.`);
      if (saved?.pantry?.length) plan.notes.push(`You usually keep ${saved.pantry.map(item => item.replaceAll("_", " ")).join(", ")}. I have kept the ingredients in this basket until you confirm what you have and how much.`);
      const greeting = saved?.tone === "direct" ? "" : saved?.tone === "warm" ? "Let's make a lovely meal. " : signature ? signaturePlanGreeting(meal, plan.stores.length > 0 && !plan.missing.some(item => !item.optional)) : meal.wantsMethod ? "Here's how to make it, and what you'll need. " : "";
      if (plan.constraintIssue) return {
        reply: plan.constraintIssue,
        ...(plan.method ? { knowledge: plan.method, knowledgeNote: KNOWLEDGE_NOTE } : {}),
        products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
        model: "meal-plan", needsClarification: true, catalogueAvailable: true,
      };
      return {
        reply: greeting + planSummary(plan), plan,
        ...(plan.method ? { knowledge: plan.method, knowledgeNote: KNOWLEDGE_NOTE } : {}),
        products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
        model: "meal-plan", needsClarification: false, catalogueAvailable: true,
      };
    }

    // A shopping list -- "2L milk, a dozen eggs, bread and 1kg mince" -- is
    // matched line by line, so each thing asked for is either found or named
    // as missing, rather than the whole sentence scored against every product.
    const list = readShoppingList(withoutConstraintClauses(resolvedShoppingMessage(message, history)));
    if (list) {
      const plan = buildListPlan(list, catalogue, constraints);
      plan.notes.push(...route.notes);
      const saved = input.profile?.enabled ? input.profile.answers : {};
      if (saved?.budget && !noahConstraintsFromTurns([...history, message]).budget) plan.notes.push(`Using your saved maximum basket budget of R${saved.budget}. Delivery fees may be extra; change your budget anytime.`);
      if (saved?.diet && saved.diet !== "no_preference") plan.notes.push(`Your saved dietary preference is ${saved.diet}; actual suitability still requires product evidence. Today's explicit requirements take priority.`);
      if (saved?.pantry?.length) plan.notes.push(`You usually keep ${saved.pantry.map(item => item.replaceAll("_", " ")).join(", ")}. I have kept the ingredients in this basket until you confirm what you have and how much.`);
      if (plan.constraintIssue) return {
        reply: plan.constraintIssue, products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
        model: "shopping-list", needsClarification: true, catalogueAvailable: true,
      };
      if (plan.stores.length) {
        return {
          reply: planSummary(plan), plan,
          products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
          model: "shopping-list", needsClarification: false, catalogueAvailable: true,
        };
      }
    }

    // Reasoning first, when it is switched on. The model proposes product ids
    // and the server keeps only the ones that are real, priced from our own
    // rows. Anything less than a usable answer falls through to keyword search
    // below rather than showing the customer an apology.
    // Stored requirements also constrain model suggestions. Private profile data is never sent to the model.
    const reasoningCatalogue = constraints.invalidBudget ? [] : catalogue.filter(product => !productConstraintIssue(product, constraints) && (!constraints.budget || fitsNoahBudget(product.priceCents, constraints.budget)));
    const reasoned = await proposeFromCatalogue(message, history, reasoningCatalogue, area);
    // A knowledge answer with no products is still an answer: a recipe, a
    // plan or a joke must not fall through to keyword search and come back as
    // "I couldn't find a matching product".
    if (reasoned && (reasoned.products.length || reasoned.services.length || reasoned.needsClarification || reasoned.knowledge || reasoned.liveInfoRequested)) {
      // The model reasons about which services the errand needs; the server
      // decides what a suggestion is allowed to be. createBooking is set here,
      // never read from the model, because nothing Noah says may create a trip
      // or an order — the customer confirms those through the real quote flow.
      const reasonedActions = reasoned.services.map((service) => ({
        type: service.type,
        title: service.title,
        notes: service.notes,
        // Search text for the address fields, so the customer lands on a form
        // that already names the place rather than one holding their sentence.
        pickupQuery: service.pickupQuery,
        destinationQuery: service.destinationQuery,
        createBooking: false,
      }));
      const allowedIds = new Set(reasoningCatalogue.map(product => product.id));
      const safeProducts = reasoned.products.filter(product => allowedIds.has(product.id));
      const safePicks = reasoned.picks.filter(pick => allowedIds.has(pick.productId));
      const prices = new Map(reasoningCatalogue.map(product => [product.id, product.priceCents]));
      const totalCents = safePicks.reduce((total, pick) => total + (prices.get(pick.productId) ?? 0) * pick.quantity, 0);
      const savedBudgetIssue = budgetIssue(totalCents, constraints);
      if (savedBudgetIssue) return { reply: savedBudgetIssue, products: [], picks: [], actions: reasonedActions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-budget", needsClarification: true, catalogueAvailable: true };
      return {
        reply: reasoned.liveInfoRequested ? `${LIVE_INFO_NOTE} ${reasoned.reply}` : reasoned.reply,
        ...(reasoned.knowledge ? { knowledge: reasoned.knowledge, knowledgeNote: KNOWLEDGE_NOTE } : {}),
        products: safeProducts,
        picks: safePicks,
        actions: reasonedActions.length ? reasonedActions : actions,
        agent: "Noah",
        bookingId: null,
        bookingIds: [],
        bookings: [],
        model: "vertex-" + (process.env.VERTEX_MODEL ?? "gemini-2.5-flash"),
        needsClarification: reasoned.needsClarification || !safeProducts.length,
        catalogueAvailable: true,
      };
    }

    // Asked for live information, without a model: said plainly, before any
    // search, so "the weather" is never answered with a list of groceries.
    if (LIVE_QUESTION.test(message) && !actions.length) {
      return { reply: `${LIVE_INFO_NOTE} I can help with anything listed on NOWWW, a ride or a delivery.`, products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: true, catalogueAvailable: true };
    }

    // Asked for a recipe Noah doesn't have, without a model: say which dishes
    // it can plan, rather than answering "how do I make beef wellington" with
    // whatever beef is on the shelf.
    if (RECIPE_QUESTION.test(message) && !actions.length) {
      return { reply: `I don't have that recipe yet. I can give you the method and build the shopping list for ${recipeNames().join(", ")} — tell me which, and for how many people.`, products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: true, catalogueAvailable: true };
    }

    // A ride or a parcel is searched for on its own words: after "bobotie for
    // 6", "a ride to the airport" was answered with mince and chutney.
    const searched = actions.length ? message : context;
    // Whole words: "weather" contains "eat", and was answered with groceries.
    const food = /\b(dinner|meals?|food|groceries|grocery|eat|eating|vegetables?|braai|hungry|starving|lunch|breakfast)\b/i.test(searched);
    const pool = constraints.merchant ? catalogue.filter(product =>
      (constraints.merchant!.scope === "meat" && !MEAT_WORDS.test(product.name)) ||
      sameMerchant(product.merchant, constraints.merchant!.name)) : catalogue;
    let matches = keywordMatches(searched, pool);
    let alternative = false;
    if (!matches.length && food) { matches = pool.filter(p => /groc|food/i.test(p.category)); alternative = true; }
    const constrained = /allerg|gluten.free|vegan|vegetarian|halal|kosher|nut.free/i.test(context) || Boolean(constraints.dietary);
    const products = constraints.invalidBudget ? [] : matches.filter(p => !productConstraintIssue(p, constraints) &&
      (!constrained || Boolean(constraints.dietary)) &&
      (!constraints.budget || fitsNoahBudget(p.priceCents, constraints.budget))).slice(0,6);
    let reply = products.length
      ? (alternative ? "I don’t have an exact match, but these grocery options are listed." : "I found these catalogue options.") + (channel === "whatsapp"
        ? " Open the link to choose quantities, pick delivery or collection, and see the total before you pay."
        : " Add items to your basket, adjust quantities, then review the total. This checkout is for delivery or collection; check collection arrangements with the merchant.")
      : constrained ? "I couldn’t find matching products with current evidence for these dietary requirements. I haven’t certified or substituted an alternative."
      : constraints.invalidBudget ? budgetIssue(0, constraints)!
      : matches.length && constraints.budget ? "No matching product fits that budget. Try a different item or adjust your budget."
      : constraints.merchant ? `I couldn't find those items from ${constraints.merchant.name}. I haven't substituted another merchant.`
      : actions.length ? "I can help you plan that service through the option below. Product checkout here is for catalogue purchases."
      : GENERAL_QUESTION.test(message) ? "Right now I can only help with what’s listed on NOWWW, a ride or a delivery, so I can’t answer that one. Tell me what you need and I’ll find it."
      : "I couldn’t find a matching product. Try a product name, groceries, beauty or fashion. I can only offer products currently listed.";
    if (!catalogue.length) reply = "There are no eligible products listed for checkout yet. Please try again after merchants add their products.";
    return { reply, products, picks: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: !products.length, catalogueAvailable: true };
  } catch {
    return { reply: "The catalogue is unavailable right now. Please try again shortly; I haven’t created an order.", products: [], picks: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], needsClarification: true, model: "catalogue-search", catalogueAvailable: false };
  }
}

export type NoahAnswer = Awaited<ReturnType<typeof answerFromCatalogue>>;

export async function answerFromCatalogue(input: Parameters<typeof catalogueAnswer>[0]) {
  const answer = await catalogueAnswer(input);
  return { ...answer, constraints: profileConstraintDefaults(input.profile, noahConstraintsFromTurns([...input.history, input.message])) };
}
