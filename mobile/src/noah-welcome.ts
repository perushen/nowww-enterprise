import { localParts, momentFor, type DayPart } from "./context";

/**
 * What Noah says before anyone has typed: the welcome half of the website's
 * lib/noah-welcome.ts, which the app cannot import from outside mobile/.
 * tests/mobile-theme.mts holds the two to the same words at every hour.
 *
 * Late at night the likeliest reasons to open NOWWW include getting home and
 * not feeling safe, so "help right now" is offered in the person's words. It is
 * a sentence Noah's safety check recognises, and it answers with the emergency
 * numbers before anything else -- without a request, so it works offline.
 */

export type NoahWelcome = { greeting: string; question: string; starters: string[] };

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
