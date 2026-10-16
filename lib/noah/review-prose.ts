import type { NoahTaskState } from "@/lib/noah/task-state";

export type NoahReviewProseInput = {
  message: string;
  intent?: NoahTaskState["intent"];
  /** Counts of validated server output, never counts asserted by a model. */
  validProducts: number;
  rideActions: number;
  parcelActions: number;
  needsClarification?: boolean;
  /** A structurally validated recipe, never an authorization. */
  hasRecipe?: boolean;
  /** Only unresolved questions derived by server input/eligibility validation. */
  unresolvedInputs?: ReadonlyArray<{ key: string; prompt: string }>;
};
export type NoahReviewProse = { reply?: string; allowKnowledge: boolean };

const KNOWLEDGE_QUESTION = /^(?:what(?:'s| is| are| does| do)?|why|how|who|when|where|tell me|explain|define|can you (?:tell|explain)|do you know)\b|\b(?:tell me a joke|meaning of|history of|recipe for)\b/i;
const COOKING_QUESTION = /\b(?:recipes?|how (?:do|to|can|would|should) (?:i |we |you )?(?:make|cook|prepare|bake)|cooking (?:method|instructions))\b/i;
const ACTION_REQUEST = /\b(?:book|booking|reserve|reservation|pay|payment|charge|refund|cancel|dispatch|track|order status|checkout|buy|purchase|order|taxi|ride|parcel|courier)\b/i;
// These are account/domain facts. Even an explanatory-looking prompt cannot
// delegate authoritative status, stock, price or research to model recall.
const DOMAIN_FACT = /\b(?:my|our|your)\s+(?:order|booking|taxi|ride|payment|refund|driver|general|account)\b|\b(?:in stock|stock (?:levels?|availability|confirmed)|open now|opening hours|weather|forecast|traffic|latest|current price|today'?s price|arranged|accepted your request|confirmed|paid|dispatched)\b/i;
/** Discussing a service, a book or an order is not permission to arrange it. */
export function noahInformationalRequest(message: string): boolean {
  const question = message.trim().replace(/^(?:(?:can|could|would) you|please)\s+/i, "");
  return /^(?:why|what|who|how|when|where|tell me about|explain|define|recommend (?:me )?(?:a )?book|suggest (?:me )?(?:a )?book|do you know)\b/i.test(question) && !/\band\s+(?:please\s+)?(?:book|buy|pay|cancel|arrange|order|add\b[^.!?]{0,100}\b(?:cart|basket))\b/i.test(message);
}
const positiveCount = (count: number) => Number.isSafeInteger(count) && count > 0;

/**
 * The model proposes IDs and general guidance; the server writes all review
 * and transaction prose. Neither provider reply nor provider question is an
 * input here, so a new synonym for success cannot change a review response.
 * A remaining free-form knowledge answer is guidance, not authoritative truth.
 */
export function noahReviewProse(input: NoahReviewProseInput): NoahReviewProse {
  const products = positiveCount(input.validProducts);
  const ride = positiveCount(input.rideActions);
  const parcel = positiveCount(input.parcelActions);
  const handoff = ride || parcel;
  const actionIntent = !noahInformationalRequest(input.message) && ACTION_REQUEST.test(input.message);
  const cookingQuestion = input.hasRecipe === true || COOKING_QUESTION.test(input.message);
  const generalQuestion = KNOWLEDGE_QUESTION.test(input.message.trim()) || cookingQuestion;
  // Ordinary conversation is not a catalogue operation. Cooking guidance may
  // accompany a reviewed basket; transaction outcomes still come only from tools.
  const allowKnowledge = !DOMAIN_FACT.test(input.message) && (input.hasRecipe === true || !actionIntent && !handoff && (!products || cookingQuestion));
  const boundedQuestion = input.unresolvedInputs?.find(item => typeof item.prompt === "string" && item.prompt.trim())?.prompt.trim().slice(0, 600);
  const review = "The app still needs to check availability and show the full total for review before you confirm. No order, booking or payment has been submitted.";

  if (products || handoff) {
    const parts = [
      ...(products ? ["Review the matched catalogue options"] : []),
      ...(ride && parcel ? ["set pickup and destination for your ride and parcel delivery"] : ride ? ["set pickup and destination for your ride"] : parcel ? ["set pickup and destination for your parcel delivery"] : []),
    ];
    const instruction = parts.join(" and ");
    return { reply: `${instruction.charAt(0).toUpperCase()}${instruction.slice(1)}. ${review}${boundedQuestion ? ` ${boundedQuestion}` : ""}`, allowKnowledge };
  }
  if (actionIntent && !cookingQuestion) {
    return { reply: boundedQuestion ?? (input.needsClarification ? "Which details should I use to prepare this for review? No order, booking or payment has been submitted." : "I can help prepare a plan for review. Any order, booking or payment still requires the app's supported confirmation flow."), allowKnowledge };
  }
  if (boundedQuestion) return { reply: boundedQuestion, allowKnowledge };
  if (allowKnowledge || generalQuestion && !DOMAIN_FACT.test(input.message)) return { allowKnowledge: true };
  return { reply: input.needsClarification ? "What would you like to find out or arrange?" : "Tell me the question or task you want help with. Any app action still needs its supported review and confirmation flow.", allowKnowledge: false };
}
