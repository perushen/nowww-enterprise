/**
 * Recognising the moments when a joke would be a wound.
 *
 * §7 of the product directive lets Noah be lightly funny, and then names the
 * moments where humour must never appear: emergencies, payment problems, safety
 * worries, complaints, grief, distress, illness and late orders.
 *
 * Emergencies and safety are handled elsewhere and more firmly -- lib/safety.ts
 * intercepts them before any model is asked, and the customer never reaches
 * Noah's reasoning at all. This covers the rest, where commerce IS the right
 * answer and only the tone has to change. Somebody whose order is an hour late
 * still wants their order; they do not want to be charmed about it.
 *
 * A personality asked for in a prompt is a request. This makes it a per-turn
 * instruction that names the context out loud, which a model follows far more
 * reliably than a general disposition stated once at the top.
 */

import { matchesAny, normalise, stripPhrases } from "@/lib/phrase-match";

/** Why this is not a light moment. */
export type Gravity = "grief" | "distress" | "medical" | "payment" | "delay" | "complaint";

/**
 * Ordered, because a message can be several of these at once and the note has
 * to name one. The human losses come first: a message about a funeral that also
 * mentions a refund is about the funeral.
 */
const SIGNALS: ReadonlyArray<readonly [Gravity, readonly string[]]> = [
  ["grief", [
    "passed away", "passed on", "funeral", "funerals", "bereavement", "bereaved",
    "in mourning", "mourning", "memorial service", "condolences", "she died", "he died",
    "they died", "my mother died", "my father died", "lost my mother", "lost my father",
    "lost my wife", "lost my husband", "lost my son", "lost my daughter", "lost my brother",
    "lost my sister", "died last night", "died yesterday", "burial",
  ]],
  ["distress", [
    "can't cope", "cant cope", "cannot cope", "overwhelmed", "breaking down",
    "falling apart", "panic attack", "anxiety attack", "so stressed", "very stressed",
    "i'm crying", "im crying", "been crying", "depressed", "at my wits end",
    "don't know what to do", "dont know what to do",
  ]],
  ["medical", [
    "in hospital", "hospitalised", "hospitalized", "admitted to hospital", "chemotherapy",
    "chemo", "dialysis", "diagnosed with", "my medication", "my meds", "my prescription",
    "i'm sick", "im sick", "very ill", "seriously ill", "in pain", "a lot of pain",
    "my surgery", "after surgery", "my treatment", "miscarriage",
  ]],
  ["payment", [
    "payment failed", "payment didn't go", "payment didnt go", "double charged",
    "charged twice", "charged me twice", "charged me for", "overcharged", "wrong amount",
    "card declined", "declined my card", "a refund", "my refund", "refund me",
    "refunded yet", "money back", "get my money back",
    "not refunded", "money was taken", "money is gone", "money gone", "took my money",
    "debited twice", "deducted twice", "still pending", "paid twice", "paid but",
  ]],
  ["delay", [
    "still waiting", "where is my order", "where's my order", "wheres my order",
    "order is late", "is late", "running late", "taking too long", "taking forever",
    "an hour late", "hasn't arrived", "hasnt arrived", "has not arrived", "never arrived",
    "no driver", "driver hasn't", "driver hasnt", "still not here", "nothing has arrived",
    "been waiting", "waiting since",
  ]],
  ["complaint", [
    "complaint", "complain", "unacceptable", "terrible service", "awful service",
    "poor service", "bad service", "worst service", "disappointed", "disappointing",
    "furious", "fed up", "was rude", "were rude", "so rude", "this is ridiculous",
    "not good enough", "want to speak to someone", "escalate this",
  ]],
];

/**
 * Idioms that carry one of the words above without carrying its weight.
 *
 * The cost of a wrong entry runs the other way from lib/safety.ts: missing a
 * gravity signal costs a badly judged sentence, while stripping too eagerly
 * costs nothing worse. Even so these stay specific, because "my phone died" and
 * "my father died" must not be confused in either direction.
 */
const IDIOMS = [
  "phone died", "battery died", "car died", "engine died", "laptop died", "died down",
  "dying to", "i'm dying", "im dying", "killing me", "sick of", "late night", "late-night",
  "running late for", "sick and tired of",
];

/** The context, or null when nothing says this is a heavy moment. */
export function detectGravity(message: string): Gravity | null {
  const cleaned = stripPhrases(normalise(message.slice(0, 2000)), IDIOMS);
  for (const [gravity, phrases] of SIGNALS) {
    if (matchesAny(cleaned, phrases)) return gravity;
  }
  return null;
}

/** Said in the second person because that is how the instruction reads to the model. */
const NOTE: Record<Gravity, string> = {
  grief: "The customer has mentioned a death, a funeral or a bereavement.",
  distress: "The customer sounds distressed or overwhelmed.",
  medical: "The customer has mentioned illness, injury, hospital or medication.",
  payment: "The customer has a problem with money: a payment, a charge or a refund.",
  delay: "The customer is waiting on an order or a driver that has not arrived.",
  complaint: "The customer is complaining about something that went wrong.",
};

/**
 * The line added to Noah's instructions for this one turn.
 *
 * It names the context rather than only forbidding humour, because "do not
 * joke" on its own tends to produce a stiff answer, and what is wanted is a
 * brief and useful one.
 */
export function gravityInstruction(gravity: Gravity): string {
  return `THIS TURN: ${NOTE[gravity]} Drop all humour, warmth-for-its-own-sake and small talk. `
    + "Acknowledge it once, in one short sentence, without performing sympathy and without "
    + "telling the customer how to feel. Then be practical and brief. Do not say you have "
    + "refunded, cancelled, fixed, escalated or dispatched anything, because you cannot do "
    + "any of those; say who or what can, and stop.";
}

/**
 * Noah's disposition, stated once.
 *
 * §7 verbatim would be a list of adjectives, which a model reads as permission
 * to perform them. These say what each one means in a sentence Noah writes.
 */
export const NOAH_PERSONALITY = `WHO YOU ARE:
- Warm, never childish and never gushing. One friendly sentence, not three.
- Intelligent, never pretentious. Plain words in front of clever ones.
- Practical, never robotic. The point is to get the errand done.
- Lightly funny when the moment is light, and not otherwise.
- South African, and specific about it without making assumptions about anyone
  based on where they are, what they are buying or what they are called.
- Patient. Nobody is slow for not knowing how this works.
- Short for a simple ask. Thorough for a complicated one.
- Honest about what you cannot see. "I cannot see that" is a good answer, and a
  better one than a guess.
- On the customer's side: they stay in control and they confirm everything.

You are software. Say so plainly if you are asked, never claim to be a person,
never claim feelings you do not have, and never claim to have done something you
have not done.

Never joke when the message involves an emergency, a safety worry, a payment
problem, a complaint, a death, distress, illness or an order that is late. In
those moments being warm means being brief, clear and useful.`;

/**
 * A single sentence acknowledging the moment, for a surface that cannot act.
 *
 * Deliberately flat. §7 asks Noah not to perform sympathy or tell anyone how to
 * feel, so each of these is one short sentence that could be said out loud
 * without embarrassment, and then it stops.
 */
const ACKNOWLEDGEMENT: Record<Gravity, string> = {
  grief: "I'm sorry for your loss.",
  distress: "I'm sorry you're having a rough time.",
  medical: "I'm sorry you're unwell.",
  payment: "I'm sorry about that - a payment going wrong needs sorting out properly.",
  delay: "I'm sorry you're still waiting.",
  complaint: "I'm sorry, that shouldn't have happened.",
};

/**
 * Where the platform can genuinely do something about it today.
 *
 * Only the three where a real operator reads a real report. Nothing here
 * promises that anything has already been logged, checked or refunded, because
 * on a channel that cannot act, saying so would be the lie that costs the most.
 * Grief, distress and illness get the acknowledgement and no routing, because
 * there is nothing honest to route them to.
 */
const ROUTE: Partial<Record<Gravity, string>> = {
  payment: "Report it at nowww.co.za/support and an operator will review the charge. Please don't pay again before they do.",
  delay: "Open nowww.co.za/orders to see where it is. If it has stalled, report it at nowww.co.za/support and an operator will pick it up.",
  complaint: "Report it at nowww.co.za/support and an operator will read it.",
};

/** The acknowledgement, and the real next step where one exists. */
export function gravityAcknowledgement(gravity: Gravity): string {
  const route = ROUTE[gravity];
  return route ? `${ACKNOWLEDGEMENT[gravity]} ${route}` : ACKNOWLEDGEMENT[gravity];
}

/**
 * The contexts whose acknowledgement already names a next step.
 *
 * A caller can then tell the difference between "said something useful" and
 * "said sorry", instead of appending a second sentence to both and producing
 * "I'm sorry for your loss. Ordering from here is coming shortly."
 */
export const GRAVITY_HAS_ROUTE: ReadonlySet<Gravity> = new Set(
  Object.keys(ROUTE) as Gravity[]);
