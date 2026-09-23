import { localParts, momentFor, type DayPart } from "@/lib/context";

/**
 * What Noah says before anyone has typed.
 *
 * The product directive (§8) asks Noah to greet by the time of day and lead
 * straight into action. The welcome used to be the same tagline and the same
 * three starters at 7am and at 1am, which reads as a poster rather than
 * someone paying attention.
 *
 * Only facts that are true by construction are used -- the clock in
 * Johannesburg and the public calendar, through `momentFor` -- so nothing here
 * can claim knowledge NOWWW does not have: no weather, no guesses about the
 * person.
 */

export type NoahWelcome = {
  /** The greeting and a question that leads into action, as two sentences. */
  greeting: string;
  question: string;
  /** Three requests worth offering now, as the person would type them. */
  starters: string[];
};

/**
 * Late at night the likeliest reasons to open NOWWW include getting home and
 * not feeling safe, so "help right now" is offered in the person's words. It is
 * a sentence Noah's safety check recognises, and it answers with the emergency
 * numbers before anything else -- without a request, so it works offline.
 */
export const HELP_NOW = "I need help now";

const QUESTION: Record<DayPart, string> = {
  morning: "What can I help you get done today?",
  lunch: "Something quick for lunch, or something else?",
  afternoon: "What do you need help with?",
  evening: "Are we sorting out dinner, a ride or something else?",
  late: "Do you need food, a ride home or help right now?",
};

function greetingFor(hour: number, part: DayPart) {
  if (part === "late") return "It’s getting late.";
  if (hour < 12) return "Good morning.";
  if (hour < 17) return "Good afternoon.";
  return "Good evening.";
}

export function noahWelcome(now: Date = new Date()): NoahWelcome {
  const { hour } = localParts(now);
  const moment = momentFor(now);
  const starters = moment.intents.slice(0, 3);
  if (moment.dayPart === "late") starters.splice(2, 1, HELP_NOW);
  return { greeting: greetingFor(hour, moment.dayPart), question: QUESTION[moment.dayPart], starters };
}
