/** Branch hours are evidence, never a property inferred from a brand or catalogue. */
export type HoursInterval = { open: string; close: string };
export type BranchHoursEvidence = {
  sourceUrl: string;
  source: "merchant" | "operator" | "official_branch";
  asOf: string;
  retrievedAt: string;
  validUntil: string;
  timeZone?: "Africa/Johannesburg";
  /** Sunday=0. An absent day is unknown; [] means explicitly closed. */
  weekly: Partial<Record<number, HoursInterval[]>>;
  /** Local YYYY-MM-DD; [] means explicitly closed, including overnight carry-in. */
  overrides?: Record<string, HoursInterval[]>;
  /** Additional operator-declared holidays; ordinary weekly hours never override these. */
  holidayDates?: string[];
};
export type OpeningHoursStatus = {
  status: "open" | "closed" | "unknown";
  reason: "schedule" | "override" | "missing" | "stale" | "invalid" | "holiday_unverified";
  localDate: string;
  timeZone: "Africa/Johannesburg";
  asOf?: string;
  retrievedAt?: string;
  sourceUrl?: string;
  hours?: HoursInterval[];
  uncertainty: string[];
};
export type BranchOrderEvidence = {
  approvalStatus?: string;
  proposalOnly?: boolean;
  available?: boolean;
  priceConfirmed?: boolean;
  serviceable?: boolean;
};
export type BranchOrderEligibility = { status: "requires_review" | "unavailable" | "unknown"; reason: string };

/** This is a display assessment. Checkout/quote revalidation remains authoritative. */
export function evaluateBranchOrderEligibility(branch: BranchOrderEvidence = {}): BranchOrderEligibility {
  if (branch.proposalOnly === true) return { status: "unavailable", reason: "Pilot proposal; ordering is unavailable." };
  if (branch.approvalStatus && branch.approvalStatus !== "APPROVED") return { status: "unavailable", reason: "Merchant is not approved to trade." };
  if (branch.available === false) return { status: "unavailable", reason: "The selected listing is unavailable." };
  if (branch.serviceable === false) return { status: "unavailable", reason: "This destination is outside supported coverage." };
  if (branch.priceConfirmed === false) return { status: "unavailable", reason: "Merchant pricing has not been confirmed." };
  if (branch.proposalOnly !== false || branch.approvalStatus !== "APPROVED" || branch.available !== true || branch.priceConfirmed !== true || branch.serviceable !== true) {
    return { status: "unknown", reason: "Ordering needs merchant, product, price and coverage validation." };
  }
  return { status: "requires_review", reason: "Request a fresh quote and review it before ordering; stock is not reserved." };
}

const DAY = 86_400_000;
const MAX_EVIDENCE_AGE = 7 * DAY;
function localParts(now: Date) {
  // SAST is UTC+02 throughout the year. Do not depend on the host timezone.
  const sast = new Date(now.getTime() + 2 * 3_600_000);
  return { date: sast.toISOString().slice(0, 10), day: sast.getUTCDay(), minute: sast.getUTCHours() * 60 + sast.getUTCMinutes() };
}
function minute(value: string, close = false) {
  if (close && value === "24:00") return 1440;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
function validIntervals(intervals: HoursInterval[]) {
  return Array.isArray(intervals) && intervals.length <= 8 && intervals.every(interval => {
    if (!interval || typeof interval.open !== "string" || typeof interval.close !== "string") return false;
    const start = minute(interval.open), end = minute(interval.close, true);
    return start !== null && end !== null && start !== end;
  });
}
function overnight(interval: HoursInterval) { return minute(interval.close, true)! < minute(interval.open)!; }
/** Statutory SA calendar; source hours still need an explicit holiday override. */
function isPublicHoliday(date: string) {
  const year = Number(date.slice(0, 4));
  const fixed = ["01-01", "03-21", "04-27", "05-01", "06-16", "08-09", "09-24", "12-16", "12-25", "12-26"];
  // Gregorian Easter, to identify Good Friday and Family Day, not merchant hours.
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), month = Math.floor((h + l - 7 * m + 114) / 31);
  const easter = Date.UTC(year, month - 1, (h + l - 7 * m + 114) % 31 + 1);
  const dates = fixed.map(day => `${year}-${day}`);
  dates.push(new Date(easter - 2 * DAY).toISOString().slice(0, 10), new Date(easter + DAY).toISOString().slice(0, 10));
  return dates.some(day => day === date || (new Date(`${day}T00:00:00Z`).getUTCDay() === 0 && new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10) === date));
}

export function resolveOpeningHours(evidence?: BranchHoursEvidence | null, now = new Date()): OpeningHoursStatus {
  const local = localParts(now);
  const base: OpeningHoursStatus = { status: "unknown", reason: "missing", localDate: local.date, timeZone: "Africa/Johannesburg", uncertainty: ["Verified branch hours are unavailable."] };
  if (!evidence) return base;
  const asOf = Date.parse(evidence.asOf), retrieved = Date.parse(evidence.retrievedAt), until = Date.parse(evidence.validUntil);
  let source: URL;
  try { source = new URL(evidence.sourceUrl); } catch { return { ...base, reason: "invalid" }; }
  if (source.protocol !== "https:" || source.username || source.password || !["merchant", "operator", "official_branch"].includes(evidence.source) || (evidence.timeZone && evidence.timeZone !== "Africa/Johannesburg") || ![asOf, retrieved, until].every(Number.isFinite) || asOf > now.getTime() || retrieved > now.getTime() || retrieved < asOf || until < asOf || !evidence.weekly || typeof evidence.weekly !== "object") return { ...base, reason: "invalid" };
  const sourced = { ...base, asOf: evidence.asOf, retrievedAt: evidence.retrievedAt, sourceUrl: source.href };
  if (now.getTime() > until || now.getTime() - asOf > MAX_EVIDENCE_AGE) return { ...sourced, reason: "stale", uncertainty: ["Branch-hours evidence is stale; current opening status is unknown."] };
  const override = Object.prototype.hasOwnProperty.call(evidence.overrides ?? {}, local.date);
  const holiday = isPublicHoliday(local.date) || evidence.holidayDates?.includes(local.date);
  if (holiday && !override) return { ...sourced, reason: "holiday_unverified", uncertainty: ["Holiday hours have not been verified for this branch."] };
  const today = override ? evidence.overrides![local.date] : evidence.weekly[local.day];
  if (today !== undefined && !validIntervals(today)) return { ...sourced, reason: "invalid" };
  if (override && today?.length === 0) return { ...sourced, status: "closed", reason: "override", hours: [], uncertainty: [] };
  const yesterday = localParts(new Date(now.getTime() - DAY));
  const previousHoliday = isPublicHoliday(yesterday.date) || evidence.holidayDates?.includes(yesterday.date);
  const previousOverride = Object.prototype.hasOwnProperty.call(evidence.overrides ?? {}, yesterday.date);
  const previous = previousOverride ? evidence.overrides![yesterday.date] : previousHoliday ? undefined : evidence.weekly[yesterday.day];
  if (previous !== undefined && !validIntervals(previous)) return { ...sourced, reason: "invalid" };
  // An explicit date override describes that date, taking precedence over a previous night's regular schedule.
  const carried = !override && previous?.some(interval => overnight(interval) && local.minute < minute(interval.close, true)!);
  const openToday = today?.some(interval => local.minute >= minute(interval.open)! && (overnight(interval) || local.minute < minute(interval.close, true)!));
  if (carried || openToday) return { ...sourced, status: "open", reason: override ? "override" : "schedule", hours: today, uncertainty: ["Published hours do not confirm stock or NOWWW ordering availability."] };
  if (today === undefined || (!override && previous === undefined)) return sourced;
  return { ...sourced, status: "closed", reason: override ? "override" : "schedule", hours: today, uncertainty: ["Published hours may be affected by unreported exceptional closures."] };
}
