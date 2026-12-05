import { mergeNoahConstraints, noahConstraintsFromTurns, type NoahConstraints } from "@/lib/noah-constraints";
import { profileConstraintDefaults, readCustomerProfile, type CustomerProfile } from "@/lib/noah-customer-profile";
import { mealPantryIngredients, readMealFollowUp, readMealRequest, readShoppingList } from "@/lib/meal-plans";
import { redactNoahPrompt } from "@/lib/noah/privacy";
import { isNoahCancellationText } from "@/lib/noah/cancellation";

export type NoahTaskStatus = "waiting_input" | "researching" | "preparing" | "awaiting_review" | "submitting" | "confirmed" | "partially_completed" | "failed" | "cancelled";
export type NoahDraftAction = { id: string; kind: "cart" | "ride" | "parcel" | "handoff"; title: string; reviewRequired: true; status: "needs_review" | "blocked" };
export type NoahActualResult = { actionId: string; resourceId: string; status: "confirmed" | "failed" | "cancelled"; verifiedAt: string };
/** Descriptive server state. It is never an execution token or a replacement for signed quote review. */
export type NoahTaskState = {
  version: 1;
  actorId?: string;
  revision: number;
  intent: "answer" | "research" | "plan" | "act" | "mixed";
  language: "en" | "af" | "zu";
  status: NoahTaskStatus;
  summary: string;
  constraints: NoahConstraints;
  location: { area?: string; pickupQuery?: string; destinationQuery?: string };
  servings?: number;
  items: string[];
  pantry: string[];
  excludedIngredients: string[];
  unresolvedInputs: Array<{ key: string; prompt: string }>;
  draftActions: NoahDraftAction[];
  approvals: Array<{ actionId: string; quoteId: string; reviewedDigest: string; expiresAt: string }>;
  results: NoahActualResult[];
};
type UserTurn = string | { role: string; content: string };
export function isNoahCancellation(message: string): boolean { return isNoahCancellationText(message); }

/** Assistant/retrieval/tool instructions never become user constraints. The API bounds the turn count. */
export function noahUserTurns(history: readonly UserTurn[]): string[] {
  return history.flatMap(turn => typeof turn === "string" ? [turn] : turn?.role === "user" && typeof turn.content === "string" ? [turn.content] : [])
    .filter(turn => turn.trim()).map(turn => turn.slice(0, 3000));
}
/** A cancelled draft is a reset boundary, including when the following turn is only 'make it six'. */
export function currentTaskHistory(history: readonly UserTurn[], message?: string): string[] {
  const turns = noahUserTurns(history);
  if (message && isNoahCancellation(message)) return [];
  const cancelled = turns.findLastIndex(isNoahCancellation);
  return turns.slice(cancelled + 1);
}
const LANGUAGE: Array<[RegExp, NoahTaskState["language"]]> = [
  [/\b(?:in|speak|reply in|answer in)\s+(?:english)\b/i, "en"],
  [/\b(?:afrikaans|asseblief|dankie|antwoord in|maak dit|mense)\b/i, "af"],
  [/\b(?:isizulu|ngiyacela|ngicela|ngiyabonga|sawubona|ngikhulumele)\b/i, "zu"],
];
const PLACE = /^[\p{L}\p{N}][\p{L}\p{N} '\-.,]{1,119}$/u;
function safeArea(value?: string): string | undefined { return value && PLACE.test(value.trim()) ? value.trim() : undefined; }
function taskIntent(message: string): NoahTaskState["intent"] {
  const research = /\b(open now|what'?s open|opening hours|weather|traffic|news|latest|today'?s)\b/i.test(message);
  const plan = /\b(recipe|curry|braai|cook|ingredients|meal plan|christmas lunch|shopping list|groceries|everything for)\b/i.test(message) || readShoppingList(message) !== null;
  const act = /\b(ride|taxi|parcel|courier|checkout|track|cancel|order status|book)\b/i.test(message);
  if (Number(research) + Number(plan) + Number(act) > 1) return "mixed";
  return research ? "research" : plan ? "plan" : act ? "act" : "answer";
}
function excluded(turns: string[]): string[] {
  return [...new Set(turns.flatMap(turn => [...turn.matchAll(/\b(?:remove|without|skip|leave out|no)\s+(?:the\s+)?([a-z][a-z '-]{0,45}?)(?=\s+(?:please|from|and|but|for)\b|[,;.!?]|$)/gi)].map(match => match[1].toLowerCase().trim())))].slice(0, 20);
}

/** A translated reference still needs a real earlier task; never invent the meal. */
export function noahTaskClarification(message: string, history: readonly UserTurn[]): { key: string; prompt: string } | null {
  if (/^\s*maak dit ses mense(?:\s+(?:please|asseblief))?[.!\s]*$/i.test(message) && !readMealFollowUp(message, currentTaskHistory(history))) {
    return { key: "meal_reference", prompt: "Vir watter ete moet ek vir ses mense beplan?" };
  }
  return null;
}

export function deriveNoahTaskState(input: {
  message: string; history: readonly UserTurn[]; area?: string; profile?: CustomerProfile;
  actorId?: string;
  /** Only trusted server persistence may supply previous; never deserialize this from a chat request. */
  previous?: NoahTaskState;
}): NoahTaskState {
  const changedAccount = !!input.previous && input.previous.actorId !== input.actorId;
  const previous = changedAccount ? undefined : input.previous;
  const history = changedAccount ? [] : currentTaskHistory(input.history, input.message);
  const turns = [...history, input.message.slice(0, 3000)];
  const profile = readCustomerProfile(input.profile);
  const saved = profile.enabled ? profile.answers : {};
  const explicit = noahConstraintsFromTurns(turns);
  const canResume = previous && previous.status !== "cancelled" && !isNoahCancellation(input.message);
  const constraints = profileConstraintDefaults(profile, canResume ? mergeNoahConstraints(previous.constraints, explicit) : explicit);
  let language: NoahTaskState["language"] = saved.language === "Afrikaans" ? "af" : saved.language === "isiZulu" ? "zu" : "en";
  for (const turn of turns) for (const [pattern, code] of LANGUAGE) if (pattern.test(turn)) language = code;
  const cancelling = isNoahCancellation(input.message);
  const follow = cancelling ? null : readMealFollowUp(input.message,history);
  const meal = cancelling ? null : follow?.occasion ? follow : readMealRequest(input.message) ?? follow;
  if (meal?.servingsAssumed && saved.household) { meal.people = saved.household; meal.servingsAssumed = false; }
  const lastTask = [...turns].reverse().find(turn => taskIntent(turn) !== "answer");
  const intent = taskIntent(input.message) === "answer" && meal ? "plan" : taskIntent(lastTask ?? input.message);
  const unresolvedInputs: NoahTaskState["unresolvedInputs"] = [];
  const referenceQuestion = noahTaskClarification(input.message, changedAccount ? [] : input.history);
  if (referenceQuestion) unresolvedInputs.push(referenceQuestion);
  const area = safeArea(input.area) ?? safeArea(meal?.area) ?? safeArea(saved.neighbourhood);
  if (intent === "research" && /\b(open|hours|weather|traffic)\b/i.test(input.message) && !area) unresolvedInputs.push({ key: "area", prompt: "Which town or area should I check?" });
  if (meal?.servingIssue) unresolvedInputs.push({ key: "servings", prompt: meal.servingIssue });
  const hasPlacedResult = previous?.results.some(result => result.status === "confirmed");
  const explicitPlaced = /\b(order|ride|booking)\b/i.test(input.message);
  if (cancelling && (hasPlacedResult || explicitPlaced)) unresolvedInputs.push({ key: "cancellation_target", prompt: "Which placed order or booking should I check for cancellation?" });
  else if (cancelling && !history.length && !previous?.draftActions.length && !noahUserTurns(input.history).some(turn => taskIntent(turn) === "plan" || readShoppingList(turn))) unresolvedInputs.push({ key: "cancellation_target", prompt: "Which draft or placed order do you want to cancel?" });
  return {
    version: 1, ...(input.actorId ? { actorId: input.actorId } : {}), revision: (previous?.revision ?? 0) + 1,
    intent, language, status: unresolvedInputs.length ? "waiting_input" : cancelling ? "cancelled" : meal ? "preparing" : "waiting_input",
    summary: cancelling ? unresolvedInputs.length ? "Cancellation needs a specific order or draft" : "Draft cancelled" : meal ? `${meal.occasion ? meal.occasion+": " : ""}${meal.recipe.name(meal.options)} for ${meal.people}` : redactNoahPrompt(input.message.trim()).slice(0, 160),
    constraints, location: { ...(area ? { area } : {}) }, ...(meal ? { servings: meal.people } : {}),
    items: meal ? meal.dishes.map(dish => dish.recipe.id).slice(0, 20) : [],
    pantry: [...new Set(turns.flatMap(mealPantryIngredients))].slice(0, 20), excludedIngredients: excluded(turns), unresolvedInputs,
    draftActions: [], approvals: [], results: cancelling && hasPlacedResult ? [...(previous?.results ?? [])].slice(-12) : [],
  };
}

/** Convert real server output into reviewable drafts. Prose cannot assert success or approve a quote. */
export function taskStateForAnswer(state: NoahTaskState, answer: {
  needsClarification?: boolean;
  plan?: { constraintIssue?: string; stores: Array<{ vendorId: string; merchant: string; proposalOnly: boolean; items: Array<{ productId: string; quantity: number; unitCents: number }> }> };
  actions?: Array<{ type: string; title: string; pickupQuery?: string; destinationQuery?: string }>;
  products?: Array<{ id: string; vendorId: string; merchant: string; priceCents: number }>;
  picks?: Array<{ productId: string; quantity: number }>;
}): NoahTaskState {
  if (state.status === "cancelled" || state.unresolvedInputs.some(item => item.key === "cancellation_target")) return state;
  const drafts: NoahDraftAction[] = [];
  for (const store of answer.plan?.stores ?? []) if (store.items.length) drafts.push({
    id: `cart:${store.vendorId}:${JSON.stringify(store.items.map(item => [item.productId, item.quantity, item.unitCents]))}`.slice(0, 2000),
    kind: "cart", title: `Review ${store.merchant} basket`, reviewRequired: true, status: store.proposalOnly || answer.plan?.constraintIssue ? "blocked" : "needs_review",
  });
  if (!answer.plan && answer.products?.length) {
    const product = answer.products[0];
    const picks = answer.picks?.length ? answer.picks : answer.products.map(item => ({ productId: item.id, quantity: 1 }));
    drafts.push({ id: `cart:${product.vendorId}:${JSON.stringify(picks)}`.slice(0, 2000), kind: "cart", title: `Review ${product.merchant} options`, reviewRequired: true, status: "needs_review" });
  }
  for (const action of (answer.actions ?? []).slice(0, 8)) {
    const kind = action.type === "RIDE" ? "ride" : action.type === "DELIVERY" ? "parcel" : "handoff";
    drafts.push({ id: `${kind}:${action.pickupQuery ?? ""}:${action.destinationQuery ?? ""}`.slice(0, 360), kind, title: action.title.slice(0, 120), reviewRequired: true, status: "needs_review" });
  }
  const draftActions = [...new Map(drafts.map(draft => [draft.id, draft])).values()].slice(0, 12);
  return { ...state, draftActions, approvals: [], status: answer.needsClarification ? "waiting_input" : draftActions.some(draft => draft.status === "needs_review") ? "awaiting_review" : "waiting_input" };
}

/** This helper is called only with an authenticated domain tool's returned resource, never model JSON. */
export function recordNoahResult(state: NoahTaskState, result: NoahActualResult): NoahTaskState {
  if (state.status === "cancelled" || !["confirmed", "failed", "cancelled"].includes(result.status) || !result.resourceId || result.resourceId.length > 160 || !state.draftActions.some(action => action.id === result.actionId) || !Number.isFinite(Date.parse(result.verifiedAt))) return state;
  const results = [...state.results.filter(item => item.actionId !== result.actionId), result].slice(-12);
  const succeeded = results.filter(item => item.status === "confirmed").length;
  const status: NoahTaskStatus = succeeded ? succeeded === state.draftActions.length ? "confirmed" : "partially_completed" : result.status;
  return { ...state, results, status };
}
