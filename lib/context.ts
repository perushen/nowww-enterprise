/**
 * What the moment suggests.
 *
 * The home screen should not greet a person at 23:00 with "Plan breakfast". This
 * turns the time of day and the South African calendar into a short greeting and
 * a handful of intents worth offering, so the first thing on screen is likely to
 * be the thing they came for.
 *
 * Everything here is derived from facts that are true by construction — the
 * clock in Johannesburg and the public holiday calendar in law. Nothing is
 * claimed that would need data we do not hold: no weather without a forecast, no
 * fixtures without a feed, no "trending" without orders.
 */

export type DayPart = "morning" | "lunch" | "afternoon" | "evening" | "late";

export type Occasion = { name: string; kind: "public-holiday" | "occasion"; daysAway: number };

export type MomentContext = {
  dayPart: DayPart;
  greeting: string;
  /** Four to six things worth offering right now, in priority order. */
  intents: string[];
  occasion?: Occasion;
};

const TIME_ZONE = "Africa/Johannesburg";

/** The clock and calendar as someone in South Africa reads them. */
export function localParts(now: Date) {
  const parts = new Intl.DateTimeFormat("en-ZA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: Number(get("hour")),
    weekday: get("weekday"),
  };
}

export function dayPartFor(hour: number): DayPart {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 14) return "lunch";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "late";
}

/** Western Easter Sunday (Anonymous Gregorian algorithm). Month is 1-based. */
export function easterSunday(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

const utc = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day);

function nthWeekday(year: number, month: number, weekday: number, n: number) {
  const first = new Date(utc(year, month, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

/**
 * South African public holidays for a year, as the Public Holidays Act sets
 * them: a holiday falling on a Sunday is observed on the Monday.
 */
export function publicHolidays(year: number) {
  const fixed: Array<[string, number, number]> = [
    ["New Year's Day", 1, 1],
    ["Human Rights Day", 3, 21],
    ["Freedom Day", 4, 27],
    ["Workers' Day", 5, 1],
    ["Youth Day", 6, 16],
    ["National Women's Day", 8, 9],
    ["Heritage Day", 9, 24],
    ["Day of Reconciliation", 12, 16],
    ["Christmas Day", 12, 25],
    ["Day of Goodwill", 12, 26],
  ];
  const easter = easterSunday(year);
  const easterMs = utc(year, easter.month, easter.day);
  const day = 86_400_000;

  const holidays = fixed.map(([name, month, date]) => {
    let at = utc(year, month, date);
    if (new Date(at).getUTCDay() === 0) at += day; // Sunday observed Monday
    return { name, at };
  });
  holidays.push({ name: "Good Friday", at: easterMs - 2 * day });
  holidays.push({ name: "Family Day", at: easterMs + day });
  return holidays.sort((x, y) => x.at - y.at);
}

/** Occasions people shop for that are not public holidays. */
export function occasions(year: number) {
  return [
    { name: "Valentine's Day", at: utc(year, 2, 14) },
    { name: "Mother's Day", at: utc(year, 5, nthWeekday(year, 5, 0, 2)) },
    { name: "Father's Day", at: utc(year, 6, nthWeekday(year, 6, 0, 3)) },
  ];
}

/** The nearest holiday or occasion today or within the next few days. */
export function upcomingOccasion(now: Date, withinDays = 3): Occasion | undefined {
  const { year, month, day } = localParts(now);
  const today = utc(year, month, day);
  const dayMs = 86_400_000;
  const candidates = [
    ...publicHolidays(year).map((h) => ({ ...h, kind: "public-holiday" as const })),
    ...publicHolidays(year + 1).map((h) => ({ ...h, kind: "public-holiday" as const })),
    ...occasions(year).map((o) => ({ ...o, kind: "occasion" as const })),
    ...occasions(year + 1).map((o) => ({ ...o, kind: "occasion" as const })),
  ]
    .map((c) => ({ ...c, daysAway: Math.round((c.at - today) / dayMs) }))
    .filter((c) => c.daysAway >= 0 && c.daysAway <= withinDays)
    .sort((a, b) => a.daysAway - b.daysAway);
  const next = candidates[0];
  return next ? { name: next.name, kind: next.kind, daysAway: next.daysAway } : undefined;
}

const BY_PART: Record<DayPart, { greeting: string; intents: string[] }> = {
  morning: { greeting: "Good morning.", intents: ["Coffee near me", "Order breakfast", "Get a ride", "Groceries for the week", "What's open now?"] },
  lunch: { greeting: "Lunch time.", intents: ["Quick lunch delivery", "Something healthy", "Lunch under R100", "Get a ride", "What's open now?"] },
  afternoon: { greeting: "Good afternoon.", intents: ["Run an errand", "Groceries", "Send a parcel", "Get a ride", "Plan dinner"] },
  evening: { greeting: "Good evening.", intents: ["Dinner tonight", "Order in", "Date night", "Groceries", "Get a ride home"] },
  late: { greeting: "Still up?", intents: ["What's open now?", "Late-night food", "Get a ride home", "Convenience store", "Snacks"] },
};

function occasionIntent(occasion: Occasion): string | undefined {
  switch (occasion.name) {
    case "Valentine's Day":
      return "Flowers and a date night";
    case "Mother's Day":
      return "Flowers for Mom";
    case "Father's Day":
      return "Something for Dad";
    case "Christmas Day":
      return "Christmas groceries";
    case "Heritage Day":
      return "Braai for Heritage Day";
    default:
      return occasion.kind === "public-holiday" ? "Holiday groceries" : undefined;
  }
}

function occasionLine(occasion: Occasion) {
  if (occasion.daysAway === 0) return occasion.name + " is today.";
  if (occasion.daysAway === 1) return occasion.name + " is tomorrow.";
  return occasion.name + " is in " + occasion.daysAway + " days.";
}

export function momentFor(now: Date = new Date()): MomentContext {
  const { hour } = localParts(now);
  const dayPart = dayPartFor(hour);
  const base = BY_PART[dayPart];
  const occasion = upcomingOccasion(now);

  const intents = [...base.intents];
  const special = occasion ? occasionIntent(occasion) : undefined;
  if (special) intents.unshift(special);

  return {
    dayPart,
    greeting: occasion ? occasionLine(occasion) : base.greeting,
    // Four to six: enough to be useful, few enough to read at a glance.
    intents: [...new Set(intents)].slice(0, 6),
    occasion,
  };
}
