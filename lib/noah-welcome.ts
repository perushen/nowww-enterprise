import { localParts, momentFor, type DayPart } from "@/lib/context";
import { customerOrderLine, isOpenOrder, type CustomerOrder } from "@/lib/customer-order-status";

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

/** How long a finished order is still worth mentioning when someone comes back. */
const RECENT_DAYS = 14;

/**
 * "Welcome back" for a returning customer, from their own latest order
 * (directive §8): "Welcome back. Your previous order is complete."
 *
 * Only said when it is true and still useful -- an order in progress, or one
 * finished in the last two weeks -- and never with a code, an address or an
 * amount, because a greeting is read over a shoulder.
 */
export function returningGreeting(orders: Array<CustomerOrder & { createdAt: string }>, now = Date.now()): string | null {
  const latest = [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  if (!latest) return null;
  if (isOpenOrder(latest)) return `Welcome back. ${customerOrderLine(latest)}`;
  const age = now - Date.parse(latest.createdAt);
  if (latest.status === "COMPLETED" && age >= 0 && age < RECENT_DAYS * 86_400_000) {
    return latest.type === "RIDE" ? "Welcome back. Your last ride is complete." : "Welcome back. Your previous order is complete.";
  }
  return null;
}
