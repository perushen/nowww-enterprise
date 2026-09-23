/**
 * Recognising that someone needs help rather than a product.
 *
 * Checked before anything else touches a message: before the catalogue is read
 * and before any model is asked. A person who types "someone is following me"
 * must not wait on a language model, must not have that sentence sent to a third
 * party, and must never be shown dinner suggestions.
 *
 * This is deliberately a plain pattern match rather than a classifier. It errs
 * towards showing the safety options, because the cost of offering emergency
 * numbers to someone who did not need them is a moment of friction, and the cost
 * of missing someone who did is not recoverable.
 *
 * NOWWW does not dispatch police, ambulance or security. Nothing here claims to.
 * It puts the real numbers one press away and says plainly what it cannot do.
 *
 * Pure, with no imports, so the web page runs it before asking the server and
 * the app carries it too: mobile/src/safety-check.ts is a byte-for-byte copy,
 * because the app cannot import from outside mobile/. tests/safety-and-context
 * .mts fails if the two differ, so change this file and copy it.
 */

 type SafetyLevel = "emergency" | "unsafe";

export type SafetyAction =
  | { kind: "call"; label: string; number: string; detail: string }
  | { kind: "share-location"; label: string; detail: string };

export type SafetyResponse = {
  level: SafetyLevel;
  reply: string;
  actions: SafetyAction[];
  /** Shown beneath the actions so nobody believes help has been sent. */
  notice: string;
};

/** Medical, fire and violence: somebody may be hurt now. */
const EMERGENCY = [
  "ambulance", "heart attack", "not breathing", "can't breathe", "cant breathe", "stopped breathing",
  "unconscious", "overdose", "bleeding badly", "severe bleeding", "stroke", "seizure", "choking",
  "house is on fire", "on fire", "fire in", "being attacked", "been attacked", "been stabbed",
  "been shot", "gunshot", "someone has a gun", "hijack", "hijacked", "carjack", "break-in", "break in",
  "breaking in", "intruder", "robbed", "robbery", "being robbed", "kidnap", "raped", "rape",
  "call the police", "call police", "call an ambulance", "emergency",
];

/** Fear and threat: not yet an emergency, but commerce is the wrong answer. */
const UNSAFE = [
  "don't feel safe", "dont feel safe", "do not feel safe", "not safe", "feel unsafe", "unsafe",
  "following me", "being followed", "someone is following", "stalking me", "stalker", "threatening me",
  "threatened me", "scared for my life", "in danger", "need help now", "help me please", "please help me",
  "get security", "armed response", "panic button", "abusive", "hurting me", "he's hurting", "she's hurting",
  "suicidal", "kill myself", "end my life", "want to die", "self harm", "self-harm",
];

/**
 * Phrases that contain an alarming word but are plainly not a crisis. Kept short
 * and specific: every entry here is a way to miss someone, so each must be an
 * everyday idiom rather than a judgement about tone.
 */
const IDIOMS = [
  "fire up", "fired up", "on fire tonight", "killing time", "kill time", "dying to", "starving",
  "emergency plumber", "emergency electrician", "emergency locksmith", "emergency vet",
  "emergency dentist", "fire extinguisher", "fire starter", "firelighter", "firelighters",
  "safe deposit", "safe to eat", "safe for kids",
];

function normalise(text: string) {
  return " " + text.toLowerCase().replace(/[’']/g, "'").split(/[^a-z0-9'-]+/).filter(Boolean).join(" ") + " ";
}

function contains(haystack: string, phrase: string) {
  return haystack.includes(" " + normalise(phrase).trim() + " ");
}

export function detectSafety(message: string): SafetyLevel | null {
  const text = normalise(message.slice(0, 2000));
  let cleaned = text;
  for (const idiom of IDIOMS) cleaned = cleaned.split(" " + normalise(idiom).trim() + " ").join(" ");
  if (EMERGENCY.some((p) => contains(cleaned, p))) return "emergency";
  if (UNSAFE.some((p) => contains(cleaned, p))) return "unsafe";
  return null;
}

/** Only numbers that are real in South Africa, and each labelled with who answers. */
const POLICE: SafetyAction = { kind: "call", label: "Call the police", number: "10111", detail: "SAPS emergency line" };
const AMBULANCE: SafetyAction = { kind: "call", label: "Call an ambulance", number: "10177", detail: "Emergency medical services" };
const ANY_MOBILE: SafetyAction = { kind: "call", label: "Emergency from a mobile", number: "112", detail: "Works from any cellphone" };
const SHARE: SafetyAction = {
  kind: "share-location",
  label: "Share my location",
  detail: "Send where you are to someone you trust",
};

export const SAFETY_DISCLAIMER =
  "NOWWW cannot send police, an ambulance or security to you. These buttons call the real services directly.";

export function safetyResponse(level: SafetyLevel): SafetyResponse {
  if (level === "emergency") {
    return {
      level,
      reply: "This sounds urgent. If anyone is in danger right now, call for help first.",
      actions: [POLICE, AMBULANCE, ANY_MOBILE, SHARE],
      notice: SAFETY_DISCLAIMER,
    };
  }
  return {
    level,
    reply: "I can help. If you are in immediate danger, call the police now. If not, share where you are with someone you trust.",
    actions: [POLICE, SHARE, ANY_MOBILE],
    notice: SAFETY_DISCLAIMER,
  };
}
