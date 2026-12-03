import { commerceCatalogue, type CommerceProduct } from "@/lib/agent-commerce";
import { noahAvailable, placeQuery, proposeFromCatalogue, type NoahRecipe } from "@/lib/ai/noah";
import { buildListPlan, buildMealPlan, planSummary, readMealFollowUp, readMealRequest, readShoppingList, type MealPlan, type ListItem } from "@/lib/meal-plans";
import { productConstraintIssue } from "@/lib/product-evidence";
import { recipeNames } from "@/lib/recipes";
import { keywordMatches } from "@/lib/noah-search";
import { parseRideIntent } from "@/lib/ride/intent";
import { budgetIssue, fitsNoahBudget, MEAT_WORDS, noahConstraintsFromTurns, sameMerchant, withoutConstraintClauses, type NoahConstraints } from "@/lib/noah-constraints";
import { freshStopListClarification, resolvedShoppingMessage, signatureMealTurn, signaturePlanGreeting } from "@/lib/noah-signature";
import { profileConstraintDefaults, type CustomerProfile } from "@/lib/noah-customer-profile";
import { routedCatalogue } from "@/lib/noah-routing";
import { currentTaskHistory, deriveNoahTaskState, isNoahCancellation, taskStateForAnswer, type NoahTaskState } from "@/lib/noah/task-state";
import { noahCapabilities, type NoahCapability, type NoahCapabilityContext } from "@/lib/noah/capabilities";
import { matchesNoahResearchRequest, noahResearchProviderState, researchNoah, type NoahResearchBranch, type NoahResearchDependencies, type NoahResearchResult } from "@/lib/noah/research";
import { loadNoahResearchBranches } from "@/lib/noah/branches";
import { coarseNoahArea } from "@/lib/noah/privacy";
import { noahArea } from "@/lib/noah-context";
import { noahAppHandoff } from "@/lib/noah/app-handoff";
import { noahAppKnowledge } from "@/lib/noah/knowledge";
import { noahInformationalRequest, noahReviewProse } from "@/lib/noah/review-prose";
import { getMapboxToken } from "@/lib/mapbox";
import { hasPayments, paymentMode } from "@/lib/env";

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
export const LIVE_INFO_NOTE = "A current source is needed to verify that information.";

/** A question for general knowledge or live information, as opposed to something to find or book. */
const GENERAL_QUESTION = /^(what|what's|whats|how|why|who|when|tell me|explain|can you tell|do you know)\b|\b(recipe|joke|meaning of|history of)\b/i;
const LIVE_QUESTION = /\b(weather|forecast|rain|news|traffic|load ?shedding|exchange rate|score|results?)\b/i;
/** Asked how to cook something: answered with the dishes Noah can plan, not "I couldn't find a product". */
const RECIPE_QUESTION = /\b(recipes?|how (?:do|to|can|would|should) (?:i |we |you )?(?:make|cook|prepare|bake))\b/i;

async function catalogueAnswer(input: {
  message: string;
  /** The customer's own earlier messages, oldest first. */
  history: string[];
  /** Bounded read-only dialogue; assistant text never grants permissions. */
  conversation?: Array<{role:"user"|"assistant";content:string}>;
  /** The town the customer is shopping in. An area, never coordinates. */
  area?: string;
  /**
   * Where the answer will be read. Only the sentence introducing a list of
   * products differs: the website has a basket beside it, WhatsApp has a link.
   */
  channel?: "web" | "whatsapp";
  profile?: CustomerProfile;
  actor?: { userId:string;role:"USER"|"ADMIN"|"VENDOR"|"DRIVER" };
  signal?:AbortSignal;
},task?:NoahTaskState) {
  const { message, history, area, channel = "web" } = input;
  const context = [...history, message].join(" ");
  const constraints = profileConstraintDefaults(input.profile, noahConstraintsFromTurns([...history, message]));
  const actions = [];
  const informational = noahInformationalRequest(message);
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
  if (!informational && /ride|taxi|airport|lift/i.test(message)) actions.push({ type: "RIDE", title: "Plan your ride", notes: "Set pickup and destination to explore your route.", pickupQuery: placeQuery(rideGuess?.pickup), destinationQuery: placeQuery(rideGuess?.destination), createBooking: false });
  if (!informational && /parcel|courier|deliver a package/i.test(message)) actions.push({ type: "DELIVERY", title: "Plan a parcel delivery", notes: "Parcel pricing and dispatch need to be arranged separately.", createBooking: false });
  try {
    const sourceCatalogue = await commerceCatalogue();
    const route = process.env.NOWWW_PILOT_MERCHANT_SCOPE === "all" ? { catalogue: sourceCatalogue, notes: [] }
      : routedCatalogue(resolvedShoppingMessage(message, history), history, sourceCatalogue, signature ? "cook" : undefined);
    const catalogue = route.catalogue;
    const reasoningCatalogue = constraints.invalidBudget ? [] : catalogue.filter(product => !productConstraintIssue(product, constraints) && (!constraints.budget || fitsNoahBudget(product.priceCents, constraints.budget)));
    // A named variation (lentil stew, coconut curry, spinach lasagne) must not
    // silently become the library's default meat dish. Let recipe reasoning
    // run before broad preset matching, retaining deterministic offline plans.
    const recipeTurn = noahAvailable() && /\b(?:recipes?|ingredients|cook|cooking|bake|make|prepare|stew|curry|lasagn[ae]|pasta|soup|dal|dhal|biryani|pie|risotto)\b/i.test(message);
    const recipeProposal = recipeTurn ? await proposeFromCatalogue(message, history, reasoningCatalogue, area, { capabilities: capabilitiesFor(input,true), task, signal: input.signal, conversation: input.conversation }) : undefined;


    // A meal Noah knows how to plan -- "a braai for 10, halaal, with dessert",
    // "mutton bunnies for 4" -- is planned from the recipe and the catalogue,
    // not left to a model: the quantities, the halaal rule and every product
    // are then the same every time, and checked by tests.
    // "Actually make it for 10" changes the meal just asked about.
    const meal = signature?.request ?? readMealRequest(message) ?? readMealFollowUp(message, history);
    if (meal && !recipeProposal?.recipe) {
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
        products: /\b(?:cart|basket)\b/i.test(message)&&plan.stores.length===1?catalogue.filter(product=>plan.stores[0].items.some(item=>item.productId===product.id)):[], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [],
        model: "meal-plan", needsClarification: false, catalogueAvailable: true,
      };
    }

    // A shopping list -- "2L milk, a dozen eggs, bread and 1kg mince" -- is
    // matched line by line, so each thing asked for is either found or named
    // as missing, rather than the whole sentence scored against every product.
    const list = recipeProposal?.recipe ? null : readShoppingList(withoutConstraintClauses(resolvedShoppingMessage(message, history)));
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

    // Reasoning for conversation and catalogue requests, when enabled. The model proposes product ids
    // and the server keeps only the ones that are real, priced from our own
    // rows. Anything less than a usable answer falls through to keyword search
    // below rather than showing the customer an apology.
    // Stored requirements also constrain model suggestions. Private profile data is never sent to the model.
    const reasoned = recipeTurn ? recipeProposal : await proposeFromCatalogue(message, history, reasoningCatalogue, area,{capabilities:capabilitiesFor(input,true),task,signal:input.signal,conversation:input.conversation});
    if (reasoned?.liveInfoRequested) {
      const research = await researchNoah({ query: message, kind: "web", area, signal: input.signal, ...(task?.language && task.language !== "en" ? { language: task.language } : {}) });
      return { ...emptyAnswer(research.reply, "grounded-research", research.status === "needs_location"), catalogueAvailable: true, research };
    }
    // A knowledge answer with no products is still an answer: a recipe, a
    // plan or a joke must not fall through to keyword search and come back as
    // "I couldn't find a matching product".
    if (reasoned && (reasoned.products.length || reasoned.services.length || reasoned.needsClarification || reasoned.knowledge || reasoned.recipe || reasoned.reply || reasoned.liveInfoRequested)) {
      // The model reasons about which services the errand needs; the server
      // decides what a suggestion is allowed to be. createBooking is set here,
      // never read from the model, because nothing Noah says may create a trip
      // or an order — the customer confirms those through the real quote flow.
      const reasonedActions = (informational ? [] : reasoned.services).map((service) => ({
        type: service.type,
        title: service.type==="RIDE"?"Plan your ride":"Plan a parcel delivery",
        notes: "Review the route and server-calculated fare before confirming. This option has not created a booking.",
        // Search text for the address fields, so the customer lands on a form
        // that already names the place rather than one holding their sentence.
        pickupQuery: service.pickupQuery,
        destinationQuery: service.destinationQuery,
        createBooking: false,
      }));
      const allowedIds = new Set(reasoningCatalogue.map(product => product.id));
      let safeProducts = reasoned.products.filter(product => allowedIds.has(product.id));
      let safePicks = reasoned.picks.filter(pick => allowedIds.has(pick.productId));
      // Recipe knowledge supplies ingredient requirements. Reuse the existing
      // server matcher and pack arithmetic instead of trusting model quantities.
      if (reasoned.recipe) {
        const quantityReview: string[] = [];
        const recipeItems: ListItem[] = reasoned.recipe.ingredients.flatMap((item): ListItem[] => {
          const unit = item.unit.toLowerCase().trim();
          const amount = item.amount;
          if (amount !== null && /^(?:g|grams?)$/.test(unit)) return [{ item: item.name, amount: amount / 1000, unit: "kg" }];
          if (amount !== null && /^(?:kg|kilograms?)$/.test(unit)) return [{ item: item.name, amount, unit: "kg" }];
          if (amount !== null && /^(?:ml|millilit(?:re|er)s?)$/.test(unit)) return [{ item: item.name, amount: amount / 1000, unit: "litre" }];
          if (amount !== null && /^(?:l|lit(?:re|er)s?)$/.test(unit)) return [{ item: item.name, amount, unit: "litre" }];
          if (amount !== null && /^(?:each|pieces?|items?|whole)$/.test(unit)) return [{ item: item.name, amount, unit: "each" }];
          quantityReview.push(`${item.name} — quantity needs review`);
          return []; // Never assume one package covers an unknown measurement.
        });
        const initialPlan = buildListPlan(recipeItems, reasoningCatalogue, constraints);
        const preferredVendor = initialPlan.stores[0]?.vendorId;
        const recipePlan = buildListPlan(recipeItems, reasoningCatalogue.filter(product => product.vendorId === preferredVendor), constraints);
        const selected = recipePlan.stores[0]?.items ?? [];
        safePicks = selected.filter(item => item.sized && Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 20).map(item => ({ productId: item.productId, quantity: item.quantity }));
        const pickIds = new Set(safePicks.map(pick => pick.productId));
        safeProducts = reasoningCatalogue.filter(product => pickIds.has(product.id));
        reasoned.recipe = { ...reasoned.recipe, missingIngredients: [...new Set([...quantityReview, ...recipePlan.missing.map(item => item.item), ...selected.filter(item => !pickIds.has(item.productId)).map(item => item.for)])] };
      }
      const prices = new Map(reasoningCatalogue.map(product => [product.id, product.priceCents]));
      const totalCents = safePicks.reduce((total, pick) => total + (prices.get(pick.productId) ?? 0) * pick.quantity, 0);
      const savedBudgetIssue = budgetIssue(totalCents, constraints);
      if (savedBudgetIssue) return { reply: savedBudgetIssue, products: [], picks: [], actions: reasonedActions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-budget", needsClarification: true, catalogueAvailable: true };
      const explicitDietary = Boolean(noahConstraintsFromTurns([message]).dietary) && !/^(?:i am|i[’\']m|we are|we[’\']re)\s+(?:a\s+)?(?:vegan|vegetarian)[.!\s]*$/i.test(message.trim());
      const dietaryRequest = constraints.dietary && !safeProducts.length && !informational && (explicitDietary || /\b(?:find|get|want|need|show|anything|something|snacks?|groceries|food|products?|options?|recipe|ingredients|cook|make)\b/i.test(message));
      const dietaryIssue = dietaryRequest ? "I couldn’t find matching products with current evidence for these dietary requirements. I haven’t certified or substituted an alternative." : undefined;
      const handoffs=reasonedActions.length?reasonedActions:actions;
      const prose=noahReviewProse({message,intent:task?.intent,validProducts:safeProducts.length,rideActions:handoffs.filter(action=>action.type==="RIDE").length,parcelActions:handoffs.filter(action=>action.type==="DELIVERY").length,needsClarification:reasoned.needsClarification,hasRecipe:Boolean(reasoned.recipe),unresolvedInputs:task?.unresolvedInputs});
      return {
        reply: reasoned.validationIssue ?? dietaryIssue ?? prose.reply ?? reasoned.reply,
        ...(reasoned.recipe && prose.allowKnowledge ? { recipe: reasoned.recipe } : {}),
        ...(prose.allowKnowledge && reasoned.knowledge ? { knowledge: reasoned.knowledge, knowledgeNote: KNOWLEDGE_NOTE } : {}),
        products: safeProducts,
        picks: safePicks,
        actions: handoffs,
        agent: "Noah",
        bookingId: null,
        bookingIds: [],
        bookings: [],
        model: "vertex-" + (process.env.VERTEX_MODEL ?? "gemini-2.5-flash"),
        needsClarification: reasoned.needsClarification || Boolean(dietaryIssue),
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
      return { reply: `I don't have that recipe yet in the offline library. My recipe reasoning service is unavailable right now. I can still give you an offline method and shopping list for ${recipeNames().join(", ")} — tell me which, and for how many people.`, products: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: true, catalogueAvailable: true };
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
    const reply = products.length
      ? (alternative ? "I don’t have an exact match, but these grocery options are listed." : "I found these catalogue options.") + (channel === "whatsapp"
        ? " Open the link to choose quantities, pick delivery or collection, and see the total before you pay."
        : " Add items to your basket, adjust quantities, then review the total. This checkout is for delivery or collection; check collection arrangements with the merchant.")
      : constrained ? "I couldn’t find matching products with current evidence for these dietary requirements. I haven’t certified or substituted an alternative."
      : constraints.invalidBudget ? budgetIssue(0, constraints)!
      : matches.length && constraints.budget ? "No matching product fits that budget. Try a different item or adjust your budget."
      : constraints.merchant ? `I couldn't find those items from ${constraints.merchant.name}. I haven't substituted another merchant.`
      : actions.length ? "I can help you plan that service through the option below. Product checkout here is for catalogue purchases."
      : GENERAL_QUESTION.test(message) ? "My general reasoning service is unavailable for that question right now. I can still work out a supported meal plan, compare clearly labelled products or explain NOWWW’s services."
      : "My conversation service is unavailable right now. You can retry your question; catalogue search, supported meal plans and the app’s normal actions are still available.";

    return { reply, products, picks: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], model: "catalogue-search", needsClarification: !products.length, catalogueAvailable: true };
  } catch {
    // A failed catalogue must not disable an unrelated knowledge answer.
    const reasoned=await proposeFromCatalogue(message,history,[],area,{capabilities:capabilitiesFor(input,false),task,signal:input.signal,conversation:input.conversation});
    const prose=noahReviewProse({message,intent:task?.intent,validProducts:0,rideActions:actions.filter(action=>action.type==="RIDE").length,parcelActions:actions.filter(action=>action.type==="DELIVERY").length,needsClarification:reasoned?.needsClarification,hasRecipe:Boolean(reasoned?.recipe),unresolvedInputs:task?.unresolvedInputs});
    if(reasoned && prose.allowKnowledge)return {reply:reasoned.validationIssue??prose.reply??reasoned.reply,...(reasoned.knowledge?{knowledge:reasoned.knowledge,knowledgeNote:KNOWLEDGE_NOTE}:{}),...(reasoned.recipe?{recipe:reasoned.recipe}:{}),products:[],picks:[],actions,agent:"Noah",bookingId:null,bookingIds:[],bookings:[],needsClarification:reasoned.needsClarification,model:"vertex-knowledge",catalogueAvailable:false};
    return { reply: "The catalogue could not connect. I can still explain a service or help plan your route; I haven’t created an order.", products: [], picks: [], actions, agent: "Noah", bookingId: null, bookingIds: [], bookings: [], needsClarification: true, model: "catalogue-search", catalogueAvailable: false };
  }
}

export type NoahAnswer={
 reply:string;products:CommerceProduct[];picks?:Array<{productId:string;quantity:number}>;
 actions:Array<{type:string;title:string;notes?:string;pickupQuery?:string;destinationQuery?:string;createBooking?:boolean}>;
 agent:string;bookingId:null;bookingIds:string[];bookings:unknown[];model:string;needsClarification:boolean;catalogueAvailable:boolean;
 knowledge?:string;knowledgeNote?:string;plan?:MealPlan;recipe?:NoahRecipe;
 basketIntent?:"add";basketItems?:Array<{productId:string;quantity:number}>;
 constraints:NoahConstraints;taskState:NoahTaskState;capabilities:NoahCapability[];research?:NoahResearchResult;
};

type NoahInput=Parameters<typeof catalogueAnswer>[0];
export type NoahAnswerDependencies={
  /** Server adapters only. The HTTP endpoint never deserializes these fields. */
  loadResearchBranches?:(area:string)=>Promise<NoahResearchBranch[]>;
  researchBranches?:NoahResearchBranch[];
  researchDependencies?:NoahResearchDependencies;
};
function capabilitiesFor(input:NoahInput,catalogueAvailable?:boolean){
 const context:NoahCapabilityContext={authenticated:Boolean(input.actor),role:input.actor?.role,catalogueAvailable,transportAvailable:Boolean(getMapboxToken()&&hasPayments()&&(paymentMode()==="test"||process.env.NOWWW_LIVE_TRANSPORT==="true")),publicResearchAvailable:noahResearchProviderState()==="ready"};
 return noahCapabilities(context);
}
const emptyAnswer=(reply:string,model:string,needsClarification=false)=>({reply,products:[] as CommerceProduct[],actions:[],agent:"Noah",bookingId:null,bookingIds:[] as string[],bookings:[],model,needsClarification,catalogueAvailable:false});

export async function answerFromCatalogue(input:NoahInput,dependencies:NoahAnswerDependencies={}):Promise<NoahAnswer> {
 const history=currentTaskHistory(input.history,input.message);
 const inlineArea=noahArea(input.message)??(/\b(?:in|near|around)\s+([\p{L}][\p{L} '\-]{1,79})[?.!]*$/iu.exec(input.message)?.[1]);
 const previousResearch=history.length?matchesNoahResearchRequest(history.at(-1)!):null;
 // A bare town answers a preceding research location question only. It never
 // becomes a destination or a transaction instruction.
 const locationReply=previousResearch&&coarseNoahArea(input.message);
 const area=coarseNoahArea(input.area)??coarseNoahArea(inlineArea)??(locationReply||undefined);
 const task=deriveNoahTaskState({...input,area,actorId:input.actor?.userId});
 const complete=<T extends {reply:string;needsClarification?:boolean;catalogueAvailable?:boolean;products?:CommerceProduct[];picks?:Array<{productId:string;quantity:number}>;plan?:MealPlan}>(answer:T)=>{
  const wantsBasket=/(?:\b(?:add|put|place|pop)\b[\s\S]{0,300}\b(?:cart|basket)\b|\badd\s+(?:(?:all|those|these|the|recipe|remaining)\s+)*(?:ingredients|items)\b)/i.test(input.message)&&!/(?:do not|don't|don’t|never)\s+(?:add|put|place|pop)\b/i.test(input.message);
  const store=answer.plan?.stores.length===1?answer.plan.stores[0]:undefined;
  const picks=store?store.items.map(item=>({productId:item.productId,quantity:item.quantity})):answer.picks??[];
  const ids=new Set(answer.products?.map(product=>product.id)??[]);
  const basketItems=wantsBasket?picks.filter(pick=>ids.has(pick.productId)&&Number.isSafeInteger(pick.quantity)&&pick.quantity>=1&&pick.quantity<=20):[];
  return {...answer,...(basketItems.length?{basketIntent:"add" as const,basketItems}:{}),constraints:task.constraints,taskState:taskStateForAnswer(task,answer),capabilities:capabilitiesFor(input,answer.catalogueAvailable)};
 };
 if(input.signal?.aborted)return complete(emptyAnswer("This request was stopped. No action was submitted.","cancelled"));
 if(isNoahCancellation(input.message)){
  const answer=emptyAnswer(task.unresolvedInputs[0]?.prompt??"The draft is cancelled. No placed order, ride or payment has been changed.","draft-cancellation",task.status==="waiting_input");
  const placed=task.unresolvedInputs.some(item=>item.key==="cancellation_target")?noahAppHandoff(input.message,input.actor?.role):null;
  return complete({...answer,...(placed?{actions:placed.actions}:{})});
 }
 const mealReference=task.unresolvedInputs.find(item=>item.key==="meal_reference");
 if(mealReference)return complete(emptyAnswer(mealReference.prompt,"task-clarification",true));
 const kind=matchesNoahResearchRequest(input.message)??(locationReply?previousResearch:null)??(LIVE_QUESTION.test(input.message)?"current":null);
 if(kind){
  const researchArea=area??coarseNoahArea(task.location.area);
  let branches:NoahResearchBranch[]=[];
  if(researchArea&&kind==="open_now")try{branches=dependencies.researchBranches??await(dependencies.loadResearchBranches??loadNoahResearchBranches)(researchArea);}catch{/* Missing branch evidence stays unknown; public research can still answer. */}
  const research:NoahResearchResult=await researchNoah({query:locationReply?history.at(-1)!:input.message,kind,area:researchArea,branches,signal:input.signal,...(task.language!=="en"?{language:task.language}:{})},dependencies.researchDependencies);
  return complete({...emptyAnswer(research.reply,"grounded-research",research.status==="needs_location"),research});
 }
 const knowledge=noahAppKnowledge(input.message);
 if(knowledge)return complete({...emptyAnswer(knowledge,"app-knowledge"),knowledge,knowledgeNote:"From NOWWW’s service definitions; no live availability or transaction outcome is implied."});
 const handoff=noahAppHandoff(input.message,input.actor?.role);
 if(handoff)return complete({...emptyAnswer(handoff.reply,"app-handoff"),actions:handoff.actions});
 return complete(await catalogueAnswer({...input,history,area},task));
}
