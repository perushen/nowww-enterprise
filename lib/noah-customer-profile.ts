import type { NoahConstraints } from "./noah-constraints";

/** Optional customer-supplied defaults, never identity, stock or purchase authority. */
export const PROFILE_CHOICES = {
  cuisine: ["south_african", "indian", "mixed"], spice: ["mild", "medium", "hot"],
  diet: ["no_preference", "vegetarian", "vegan", "halal"],
  pantry: ["rice", "oil", "salt", "pepper", "onions", "garlic", "ginger", "potatoes", "tomatoes", "flour", "sugar", "milk", "eggs", "butter", "pap", "beans", "lentils", "curry_powder", "cumin", "coriander", "chilli", "vinegar"],
  orderingStyle: ["value", "speed", "balanced"], substitutions: ["ask", "no"],
  merchantPreference: ["freshstop", "foodlovers", "no_preference"], fulfilment: ["delivery", "collection", "ask"],
  language: ["English", "Afrikaans", "isiZulu"], tone: ["witty", "warm", "direct"], routine: ["weekly", "topup", "occasion"],
} as const;
type Choice<K extends keyof typeof PROFILE_CHOICES> = typeof PROFILE_CHOICES[K][number];
export type ProfileAnswers = {
  household?: number; budget?: number; neighbourhood?: string;
  cuisine?: Choice<"cuisine">; spice?: Choice<"spice">; diet?: Choice<"diet">;
  pantry?: Array<Choice<"pantry">>; orderingStyle?: Choice<"orderingStyle">;
  substitutions?: Choice<"substitutions">; merchantPreference?: Choice<"merchantPreference">;
  fulfilment?: Choice<"fulfilment">; language?: Choice<"language">; tone?: Choice<"tone">; routine?: Choice<"routine">;
};
export type ProfileQuestionId = keyof ProfileAnswers;
export type ProfileQuestion = { id: ProfileQuestionId; prompt: string; optional: boolean; type: "number" | "coarse_area" | "choice" | "multi_choice"; choices?: readonly string[]; min?: number; max?: number };
export const PROFILE_QUESTIONS: readonly ProfileQuestion[] = [
  { id: "household", prompt: "How many people do you usually shop or cook for?", optional: true, type: "number", min: 1, max: 20 },
  { id: "budget", prompt: "What is your usual maximum basket budget in rand? Delivery fees may be extra.", optional: true, type: "number", min: 100, max: 5000 },
  { id: "neighbourhood", prompt: "Which neighbourhood should I keep in mind? Please give only the area, not a street address.", optional: true, type: "coarse_area", max: 80 },
  { id: "cuisine", prompt: "Which cooking style do you usually prefer?", optional: true, type: "choice", choices: PROFILE_CHOICES.cuisine },
  { id: "spice", prompt: "How spicy do you usually like your food?", optional: true, type: "choice", choices: PROFILE_CHOICES.spice },
  { id: "diet", prompt: "Would you like to save an optional dietary preference? This is not allergy or certification evidence.", optional: true, type: "choice", choices: PROFILE_CHOICES.diet },
  { id: "pantry", prompt: "Which basics do you usually keep? I will still ask whether you have enough for a particular basket.", optional: true, type: "multi_choice", choices: PROFILE_CHOICES.pantry, max: 12 },
  { id: "orderingStyle", prompt: "When comparing available options, should I prioritise value, speed or a balance?", optional: true, type: "choice", choices: PROFILE_CHOICES.orderingStyle },
  { id: "substitutions", prompt: "Should I ask about substitutions, or avoid them? Neither choice approves a purchase.", optional: true, type: "choice", choices: PROFILE_CHOICES.substitutions },
  { id: "merchantPreference", prompt: "Do you have a usual merchant preference? Actual branches and availability still need checking.", optional: true, type: "choice", choices: PROFILE_CHOICES.merchantPreference },
  { id: "fulfilment", prompt: "Do you usually prefer delivery, collection, or deciding each time?", optional: true, type: "choice", choices: PROFILE_CHOICES.fulfilment },
  { id: "language", prompt: "Which language would you prefer for our conversation?", optional: true, type: "choice", choices: PROFILE_CHOICES.language },
  { id: "tone", prompt: "Would you prefer a witty, warm or direct tone?", optional: true, type: "choice", choices: PROFILE_CHOICES.tone },
  { id: "routine", prompt: "Are your usual baskets weekly shops, top-ups or occasional orders?", optional: true, type: "choice", choices: PROFILE_CHOICES.routine },
];
export type CustomerProfile = { version: 1; enabled: boolean; offersConsent: boolean; consentAt: string | null; updatedAt: string | null; answers: ProfileAnswers; skipped: ProfileQuestionId[] };
export type ProfileOperation = { op: "update"; enabled?: boolean; offersConsent?: boolean; answers?: ProfileAnswers; skipped?: ProfileQuestionId[] } | { op: "disable" } | { op: "delete" };
export type ProfileLearningCandidate = { questionId: ProfileQuestionId; value: NonNullable<ProfileAnswers[ProfileQuestionId]>; prompt: string };

const ids = new Set<string>(PROFILE_QUESTIONS.map(question => question.id));
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
const timestamp = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const boundedInteger = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

function answers(value: unknown): ProfileAnswers | null {
  if (!record(value) || !Object.keys(value).every(key => ids.has(key))) return null;
  for (const [key, item] of Object.entries(value)) {
    if (key === "household") { if (!boundedInteger(item, 1, 20)) return null; }
    else if (key === "budget") { if (!boundedInteger(item, 100, 5000)) return null; }
    else if (key === "neighbourhood") {
      // Deliberately excludes addresses, coordinates, contacts and free prose.
      if (typeof item !== "string" || !item.trim() || item !== item.trim() || item.length > 80 || !/^[\p{L}][\p{L} '\-]*$/u.test(item) || item.split(/\s+/).length > 8 || /\b(street|road|avenue|lane|drive|crescent|address|coordinates?|password|ignore|instructions?)\b/i.test(item)) return null;
    } else if (key === "pantry") {
      if (!Array.isArray(item) || item.length > 12 || new Set(item).size !== item.length || !item.every(entry => typeof entry === "string" && (PROFILE_CHOICES.pantry as readonly string[]).includes(entry))) return null;
    } else if (typeof item !== "string" || !(PROFILE_CHOICES[key as Exclude<keyof typeof PROFILE_CHOICES, "pantry">] as readonly string[]).includes(item)) return null;
  }
  return { ...value, ...(Array.isArray(value.pantry) ? { pantry: [...value.pantry] } : {}) } as ProfileAnswers;
}
function skippedIds(value: unknown): ProfileQuestionId[] | null {
  return Array.isArray(value) && value.length <= ids.size && new Set(value).size === value.length && value.every(id => typeof id === "string" && ids.has(id)) ? [...value] as ProfileQuestionId[] : null;
}
export function emptyCustomerProfile(): CustomerProfile {
  return { version: 1, enabled: false, offersConsent: false, consentAt: null, updatedAt: null, answers: {}, skipped: [] };
}
export function validateCustomerProfile(value: unknown): CustomerProfile | null {
  if (!record(value) || !onlyKeys(value, ["version", "enabled", "offersConsent", "consentAt", "updatedAt", "answers", "skipped"]) || value.version !== 1 || typeof value.enabled !== "boolean" || typeof value.offersConsent !== "boolean") return null;
  const parsed = answers(value.answers), skipped = skippedIds(value.skipped);
  if (!parsed || !skipped || (value.updatedAt !== null && !timestamp(value.updatedAt))) return null;
  if (value.enabled ? !timestamp(value.consentAt) || !timestamp(value.updatedAt) : value.consentAt !== null || value.offersConsent !== false) return null;
  if (!value.enabled && (Object.keys(parsed).length || skipped.length)) return null;
  if (value.consentAt && value.updatedAt && value.consentAt > value.updatedAt) return null;
  if (skipped.some(id => Object.hasOwn(parsed, id))) return null;
  return { version: 1, enabled: value.enabled, offersConsent: value.offersConsent, consentAt: value.consentAt as string | null, updatedAt: value.updatedAt as string | null, answers: parsed, skipped };
}
/** Malformed or future-version server data never enables personalisation. */
export function readCustomerProfile(value: unknown): CustomerProfile { return validateCustomerProfile(value) ?? emptyCustomerProfile(); }
export function readProfileOperation(value: unknown): ProfileOperation | null {
  if (!record(value)) return null;
  if (value.op === "disable" || value.op === "delete") return onlyKeys(value, ["op"]) ? { op: value.op } : null;
  if (value.op !== "update" || !onlyKeys(value, ["op", "enabled", "offersConsent", "answers", "skipped"]) || Object.keys(value).length === 1) return null;
  if (Object.hasOwn(value, "enabled") && typeof value.enabled !== "boolean" || Object.hasOwn(value, "offersConsent") && typeof value.offersConsent !== "boolean") return null;
  const parsed = Object.hasOwn(value, "answers") ? answers(value.answers) : undefined;
  const skipped = Object.hasOwn(value, "skipped") ? skippedIds(value.skipped) : undefined;
  if (parsed === null || skipped === null || parsed && skipped?.some(id => Object.hasOwn(parsed, id))) return null;
  return { op: "update", ...(Object.hasOwn(value, "enabled") ? { enabled: value.enabled as boolean } : {}), ...(Object.hasOwn(value, "offersConsent") ? { offersConsent: value.offersConsent as boolean } : {}), ...(parsed ? { answers: parsed } : {}), ...(skipped ? { skipped } : {}) };
}
/** Pure reducer; authentication, explicit consent UI and persistence belong to the server caller. */
export function applyProfileOperation(current: unknown, input: unknown, serverNowIso: string): CustomerProfile | null {
  if (!timestamp(serverNowIso)) return null;
  const operation = readProfileOperation(input);
  if (!operation) return null;
  if (operation.op === "delete") return emptyCustomerProfile();
  const profile = readCustomerProfile(current);
  if (profile.updatedAt && serverNowIso < profile.updatedAt) return null;
  if (operation.op === "disable") return { ...emptyCustomerProfile(), updatedAt: serverNowIso };
  const enabled = operation.enabled ?? profile.enabled;
  if (operation.enabled === false) return operation.offersConsent === true ? null : { ...emptyCustomerProfile(), updatedAt: serverNowIso };
  const saved = { ...profile.answers, ...operation.answers };
  let skipped = operation.skipped ?? profile.skipped;
  // Explicitly skipping an already answered question removes its saved answer.
  if (operation.skipped) for (const id of operation.skipped) delete saved[id];
  if (operation.answers) skipped = skipped.filter(id => !Object.hasOwn(operation.answers!, id));
  const offersConsent = operation.offersConsent ?? profile.offersConsent;
  if (!enabled && operation.offersConsent === true) return null;
  return validateCustomerProfile({ version: 1, enabled, offersConsent: enabled && offersConsent, consentAt: enabled ? profile.enabled ? profile.consentAt : serverNowIso : null, updatedAt: serverNowIso, answers: saved, skipped });
}
/** Exactly one optional question; disabled profiles never prompt for learning. */
export function nextProfileQuestion(value: unknown): ProfileQuestion | null {
  const profile = readCustomerProfile(value);
  return profile.enabled ? PROFILE_QUESTIONS.find(question => !Object.hasOwn(profile.answers, question.id) && !profile.skipped.includes(question.id)) ?? null : null;
}

const COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
/** Proposes a confirmation only; it never saves or infers from one-off orders. */
export function suggestProfileLearning(message: string, value: unknown): ProfileLearningCandidate | null {
  const profile = readCustomerProfile(value);
  if (!profile.enabled || typeof message !== "string" || message.length > 2000 || /\b(allerg(?:y|ies|ic)|health|medical|diabet\w*|pregnan\w*|card|payment|password|address|never|not|today|tonight|only|maybe)\b|\bdon['’]?t\b/i.test(message)) return null;
  let questionId: ProfileQuestionId | undefined, candidate: ProfileLearningCandidate["value"] | undefined;
  const household = /^\s*(?:please\s+)?i\s+(?:usually\s+(?:cook|shop)\s+for|normally\s+(?:cook|shop)\s+for)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?!\s*(?:[–—\-/]|to\b|or\b))/i.exec(message);
  const budget = /^\s*my\s+usual\s+(?:basket\s+)?budget\s+is\s+(?:R|ZAR)\s*(\d+)\b(?![.,]\d|\s*(?:[–—\-/]|to\b|or\b))/i.exec(message);
  const spice = /^\s*(?:please\s+)?remember\s+(?:that\s+)?i\s+(?:like|prefer)\s+(mild|medium|hot|spicy)\s+food\b/i.exec(message);
  if (household) { questionId = "household"; candidate = COUNTS[household[1].toLowerCase()] ?? Number(household[1]); }
  else if (budget) { questionId = "budget"; candidate = Number(budget[1]); }
  else if (spice) { questionId = "spice"; candidate = spice[1].toLowerCase() === "spicy" ? "hot" : spice[1].toLowerCase(); }
  if (!questionId || candidate === undefined || !answers({ [questionId]: candidate }) || profile.answers[questionId] === candidate || profile.skipped.includes(questionId)) return null;
  return { questionId, value: candidate, prompt: `Would you like me to save ${questionId === "budget" ? `R${candidate} as your usual maximum basket budget` : questionId === "household" ? `${candidate} people as your usual household size` : `${candidate} as your usual spice preference`}? You can change or remove it later.` };
}
/** Hints are labelled preferences, never hard merchant matches or pantry availability. */
export function profileHints(value: unknown): string[] {
  const profile = readCustomerProfile(value);
  if (!profile.enabled) return [];
  return Object.entries(profile.answers).filter(([key]) => !["diet", "budget", "neighbourhood"].includes(key)).map(([key, answer]) =>
    `Saved customer preference ${key}: ${JSON.stringify(answer)}. ${key === "pantry" ? "Usual pantry basics only; confirm current quantities before excluding items." : key === "merchantPreference" ? "Preference only; verify actual merchant, stock and serviceability." : "Current explicit instructions take priority; this grants no purchase permission."}`);
}
/** Budget/diet are the only automatic constraints. Current explicit modes override saved modes; current allergy exclusions are retained. */
export function profileConstraintDefaults(value: unknown, current: NoahConstraints = {}): NoahConstraints {
  const profile = readCustomerProfile(value);
  if (!profile.enabled) return { ...current };
  const result: NoahConstraints = { ...current };
  if (!current.budget && !current.invalidBudget && profile.answers.budget !== undefined) result.budget = { maximumCents: profile.answers.budget * 100, inclusive: true, currency: "ZAR" };
  const diet = profile.answers.diet;
  const hasCurrentMode = current.dietary?.vegan !== undefined || current.dietary?.vegetarian !== undefined || current.dietary?.halal !== undefined;
  if (!hasCurrentMode && diet && diet !== "no_preference") result.dietary = { [diet]: true, ...current.dietary };
  return result;
}
