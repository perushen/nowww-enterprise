/** Client-safe engineering contract. No merchant hours, limits or agreement is inferred. */
export type MerchantOperatingInterval = { open: string; close: string };
export type MerchantOperatingPolicy = {
  version: 1;
  timeZone: "Africa/Johannesburg";
  /** Sunday=0, every day explicit; [] means closed. Split overnight at midnight. */
  weekly: Record<string, MerchantOperatingInterval[]>;
  /** Reviewed local date overrides, including public holidays. */
  overrides: Record<string, MerchantOperatingInterval[]>;
  maxActiveOrders: number;
  maxOrderCents: number;
};
export class MerchantOperatingValidationError extends Error {}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
function exact(value: Record<string, unknown>, keys: string[]) { return Object.keys(value).every(key => keys.includes(key)); }
function invalid(message: string): never { throw new MerchantOperatingValidationError(message); }
function minute(value: unknown, closing = false): number | null {
  if (closing && value === "24:00") return 1440;
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}
export function validMerchantOperatingDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const at = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}
function intervals(raw: unknown): MerchantOperatingInterval[] {
  if (!Array.isArray(raw) || raw.length > 8) return invalid("Use up to eight opening intervals per day, or an empty list for closed.");
  const result = raw.map(value => {
    if (!object(value) || !exact(value, ["open", "close"])) return invalid("Each opening interval needs only open and close.");
    const start = minute(value.open), end = minute(value.close, true);
    if (start === null || end === null || start >= end) return invalid("Use opening times before closing times; split overnight hours at midnight (24:00).");
    return { open: value.open as string, close: value.close as string };
  }).sort((a, b) => minute(a.open)! - minute(b.open)!);
  if (result.some((value, index) => index > 0 && minute(value.open)! < minute(result[index - 1].close, true)!)) return invalid("Opening intervals must not overlap.");
  return result;
}
export function parseMerchantOperatingPolicy(raw: unknown): MerchantOperatingPolicy {
  if (!object(raw) || !exact(raw, ["version", "timeZone", "weekly", "overrides", "maxActiveOrders", "maxOrderCents"]) || raw.version !== 1 || raw.timeZone !== "Africa/Johannesburg") return invalid("Use policy version 1 and the Africa/Johannesburg time zone.");
  if (!Number.isSafeInteger(raw.maxActiveOrders) || Number(raw.maxActiveOrders) < 1 || Number(raw.maxActiveOrders) > 2_147_483_647 || !Number.isSafeInteger(raw.maxOrderCents) || Number(raw.maxOrderCents) < 1 || Number(raw.maxOrderCents) > 2_147_483_647) return invalid("Set positive whole-number order capacity and an order limit in cents.");
  const days = ["0", "1", "2", "3", "4", "5", "6"];
  if (!object(raw.weekly) || Object.keys(raw.weekly).length !== 7 || !exact(raw.weekly, days)) return invalid("Provide all seven days (Sunday 0 through Saturday 6); use an empty list for closed.");
  const weekly = Object.fromEntries(days.map(day => [day, intervals((raw.weekly as Record<string, unknown>)[day])]));
  if (raw.overrides !== undefined && (!object(raw.overrides) || Object.keys(raw.overrides).length > 366)) return invalid("Use dated opening overrides, up to 366 dates.");
  const overrides = Object.fromEntries(Object.entries(raw.overrides ?? {}).map(([date, value]) => {
    if (!validMerchantOperatingDate(date)) return invalid("Opening overrides need real local calendar dates in YYYY-MM-DD format.");
    return [date, intervals(value)];
  }));
  return { version: 1, timeZone: "Africa/Johannesburg", weekly, overrides, maxActiveOrders: Number(raw.maxActiveOrders), maxOrderCents: Number(raw.maxOrderCents) };
}

/** Statutory recurring SA holidays and Sunday observation. Special proclaimed
 * dates must be supplied as reviewed overrides/closures by the operator. */
export function isMerchantOperatingHoliday(date: string) {
  const year = Number(date.slice(0, 4)), dayMs = 86_400_000;
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451), month = Math.floor((h + l - 7 * m + 114) / 31);
  const easter = Date.UTC(year, month - 1, (h + l - 7 * m + 114) % 31 + 1);
  const dates = ["01-01", "03-21", "04-27", "05-01", "06-16", "08-09", "09-24", "12-16", "12-25", "12-26"].map(day => `${year}-${day}`);
  dates.push(new Date(easter - 2 * dayMs).toISOString().slice(0, 10), new Date(easter + dayMs).toISOString().slice(0, 10));
  return dates.some(day => day === date || new Date(`${day}T00:00:00Z`).getUTCDay() === 0 && new Date(Date.parse(`${day}T00:00:00Z`) + dayMs).toISOString().slice(0, 10) === date);
}
export type MerchantOperatingEvaluation = {
  status: "PAUSED" | "UNKNOWN" | "POLICY_REQUIRED" | "INVALID_POLICY" | "CLOSED" | "AT_CAPACITY" | "OVER_ORDER_LIMIT" | "OPEN";
  reason: string;
  canAcceptNewOrders: boolean;
  evaluatedAt: string;
  localDate: string;
  localTime: string;
  policyRequired: boolean;
  policyConfigured: boolean;
  policyValid: boolean;
  activeOrders: number;
  maxActiveOrders: number | null;
  maxOrderCents: number | null;
};
export function evaluateMerchantOperatingPolicy(input: { acceptingOrders: boolean; policy: unknown; activeOrders: number; totalCents?: number; policyRequired?: boolean; now?: Date }): MerchantOperatingEvaluation {
  const now = input.now ?? new Date(), local = new Date(now.getTime() + 7_200_000), localDate = local.toISOString().slice(0, 10), localTime = local.toISOString().slice(11, 16);
  let policy: MerchantOperatingPolicy | null = null;
  try { if (input.policy != null) policy = parseMerchantOperatingPolicy(input.policy); } catch { /* Configured malformed policy fails closed. */ }
  const base = { evaluatedAt: now.toISOString(), localDate, localTime, policyRequired: input.policyRequired === true, policyConfigured: input.policy != null, policyValid: policy !== null, activeOrders: input.activeOrders, maxActiveOrders: policy?.maxActiveOrders ?? null, maxOrderCents: policy?.maxOrderCents ?? null };
  const result = (status: MerchantOperatingEvaluation["status"], reason: string, canAcceptNewOrders = false): MerchantOperatingEvaluation => ({ ...base, status, reason, canAcceptNewOrders });
  if (input.acceptingOrders !== true) return result("PAUSED", "This store has paused new orders. Existing orders remain active.");
  if (input.policy == null) return input.policyRequired ? result("POLICY_REQUIRED", "This store needs operator-approved opening hours and order limits before taking new orders.") : result("UNKNOWN", "Current opening hours and order capacity are unverified. Review availability before ordering.", true);
  if (!policy) return result("INVALID_POLICY", "This store's operating policy needs operator review before taking new orders.");
  const overridden = Object.prototype.hasOwnProperty.call(policy.overrides, localDate);
  if (!overridden && isMerchantOperatingHoliday(localDate)) return result("CLOSED", "This store needs an explicit reviewed opening schedule for this public holiday.");
  const schedule = overridden ? policy.overrides[localDate] : policy.weekly[String(local.getUTCDay())];
  const at = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (!schedule.some(interval => at >= minute(interval.open)! && at < minute(interval.close, true)!)) return result("CLOSED", "This store is outside its approved ordering hours. Please try during opening hours.");
  if (!Number.isSafeInteger(input.activeOrders) || input.activeOrders < 0 || input.activeOrders >= policy.maxActiveOrders) return result("AT_CAPACITY", "This store is at its approved order capacity. Please try again after an existing order finishes.");
  if (input.totalCents !== undefined && (!Number.isSafeInteger(input.totalCents) || input.totalCents < 0 || input.totalCents > policy.maxOrderCents)) return result("OVER_ORDER_LIMIT", "This order exceeds the store's approved total limit, including delivery. Reduce the basket and review again.");
  return result("OPEN", "Within approved ordering hours and order capacity. Checkout still verifies current stock, prices and eligibility.", true);
}

export type MerchantOperatingMutation = { expectedRevision: number; reason: string; acceptingOrders?: boolean; policy?: MerchantOperatingPolicy | null; vendorId?: string };
export type MerchantOperatingSnapshotDTO = {
  vendorId: string;
  businessName: string;
  approvalStatus: string;
  proposalOnly: boolean;
  services: string[];
  revision: number;
  acceptingOrders: boolean;
  policy: MerchantOperatingPolicy | null;
  activeOrders: number;
  evaluation: MerchantOperatingEvaluation;
  /** Authorized targeted operator read only; never merchant/public responses. */
  recentDecisions?: Array<{ id: string; actorId: string; actorRole: string; reason: string; revision: number; at: string; changes: { policyChanged: boolean; acceptingOrders?: { from: boolean; to: boolean } } }>;
};
export function parseMerchantOperatingMutation(raw: unknown, admin: boolean): MerchantOperatingMutation {
  const keys = admin ? ["vendorId", "expectedRevision", "reason", "acceptingOrders", "policy"] : ["expectedRevision", "reason", "acceptingOrders"];
  if (!object(raw) || !exact(raw, keys) || !Number.isSafeInteger(raw.expectedRevision) || Number(raw.expectedRevision) < 0 || Number(raw.expectedRevision) >= 2_147_483_647) return invalid("Send the current revision and only the permitted operating settings.");
  const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";
  const reasonCharacters = Array.from(reason).length;
  if (reasonCharacters < 10 || reasonCharacters > 1000) return invalid("Explain this operating decision in 10 to 1000 characters.");
  if (raw.acceptingOrders !== undefined && typeof raw.acceptingOrders !== "boolean") return invalid("Choose whether the store accepts new orders.");
  if (!admin && typeof raw.acceptingOrders !== "boolean" || admin && raw.acceptingOrders === undefined && raw.policy === undefined) return invalid("Choose an operating setting to update.");
  if (admin && (typeof raw.vendorId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(raw.vendorId))) return invalid("Choose a valid merchant to review.");
  return { expectedRevision: Number(raw.expectedRevision), reason, ...(raw.acceptingOrders === undefined ? {} : { acceptingOrders: raw.acceptingOrders as boolean }), ...(admin ? { vendorId: raw.vendorId as string } : {}), ...(admin && raw.policy !== undefined ? { policy: raw.policy === null ? null : parseMerchantOperatingPolicy(raw.policy) } : {}) };
}
