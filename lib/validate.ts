/**
 * Say what a request body is allowed to be, once, where it can be tested.
 *
 * Thirty-three routes call `req.json()` and then reach into the result. None of
 * them checks that the result is an object: `JSON.parse` is happy to return a
 * string, a number, an array or null, and `body.amountCents` on any of those is
 * either silently `undefined` or a thrown TypeError that becomes a 500. The
 * second is a bad error; the first is worse, because an undefined field can
 * read as "not supplied" and take a default.
 *
 * WHY NOT A VALIDATION LIBRARY. This repository has a consistent house style —
 * `validateProduct`, `validateMerchantProfile`, `validPhone` — that is strict,
 * dependency-free, and writes errors in the product's voice ("Use a price from
 * R0.50 to R100,000"). Adding zod would put a second idiom beside it, add a
 * runtime dependency to a payment path, and lose those messages. What a library
 * actually buys is the guarantee — typed output, unknown keys refused, one
 * place to change — and that is what this file provides instead.
 *
 * Everything here fails closed: an unknown key is an error rather than ignored,
 * because silently dropping a field the caller believed in is how a client ends
 * up thinking it set a price it did not.
 */

/** A message that is safe to return to the caller and useful to them. */
export class ValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/**
 * Keys that must never be accepted from a caller, whatever the shape says.
 *
 * `JSON.parse` does not itself pollute a prototype, but the parsed object can
 * carry a literal `__proto__` key which a later spread or assign can promote.
 * Refusing them at the door costs nothing and removes the whole class.
 */
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Control characters have no business in a submitted string. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/**
 * Read a JSON body, or fail with something the caller can act on.
 *
 * Returns a null-prototype object so that a later property read cannot reach
 * `Object.prototype`.
 */
export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new ValidationError("That request could not be read. Send valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("That request could not be read. Send a JSON object.");
  }
  const body = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) throw new ValidationError("That request contains a field that is not allowed.");
    body[key] = value;
  }
  return body;
}

/**
 * Refuse any key the route did not ask for.
 *
 * This is the mass-assignment guard. A route that reads three fields and
 * ignores a fourth is fine until someone adds a fourth field to the model.
 */
export function only(body: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) {
    // The names are the caller's own, so echoing them discloses nothing, and
    // without them "unexpected field" is untraceable from a client.
    throw new ValidationError(`Unexpected field: ${extra.slice(0, 3).join(", ")}`);
  }
}

export function requireString(
  body: Record<string, unknown>,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {},
): string {
  const { min = 1, max = 1000, label = key } = opts;
  const raw = body[key];
  if (typeof raw !== "string") throw new ValidationError(`${label} is required.`);
  const value = raw.trim();
  if (CONTROL_CHARS.test(value)) throw new ValidationError(`${label} contains characters that are not allowed.`);
  if (value.length < min) throw new ValidationError(`${label} must contain at least ${min} characters.`);
  if (value.length > max) throw new ValidationError(`${label} must contain at most ${max} characters.`);
  return value;
}

export function optionalString(
  body: Record<string, unknown>,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {},
): string | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  return requireString(body, key, opts);
}

/**
 * An amount in minor units.
 *
 * Money is integer cents everywhere in this codebase, so a float here is a bug
 * in the caller and is refused rather than rounded: rounding silently is how
 * one cent goes missing per order and nobody can say where.
 */
export function requireCents(
  body: Record<string, unknown>,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {},
): number {
  const { min = 0, max = 100_000_00, label = key } = opts;
  const raw = body[key];
  if (typeof raw !== "number" || !Number.isFinite(raw)) throw new ValidationError(`${label} must be an amount.`);
  if (!Number.isInteger(raw)) throw new ValidationError(`${label} must be a whole number of cents.`);
  if (raw < min) throw new ValidationError(`${label} must be at least ${min} cents.`);
  if (raw > max) throw new ValidationError(`${label} must be at most ${max} cents.`);
  return raw;
}

export function requireInt(
  body: Record<string, unknown>,
  key: string,
  opts: { min?: number; max?: number; label?: string } = {},
): number {
  const { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, label = key } = opts;
  const raw = body[key];
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    throw new ValidationError(`${label} must be a whole number.`);
  }
  if (raw < min || raw > max) throw new ValidationError(`${label} must be between ${min} and ${max}.`);
  return raw;
}

export function requireBool(body: Record<string, unknown>, key: string, label = key): boolean {
  const raw = body[key];
  if (typeof raw !== "boolean") throw new ValidationError(`${label} must be true or false.`);
  return raw;
}

export function requireOneOf<T extends string>(
  body: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  label = key,
): T {
  const raw = body[key];
  if (typeof raw !== "string" || !(allowed as readonly string[]).includes(raw)) {
    throw new ValidationError(`${label} must be one of: ${allowed.join(", ")}.`);
  }
  return raw as T;
}

export function optionalOneOf<T extends string>(
  body: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  label = key,
): T | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  return requireOneOf(body, key, allowed, label);
}

/**
 * An identifier this system issued: a cuid, a uuid, or a prefixed fixture id.
 *
 * Bounded and character-restricted because an id goes into a database query and
 * into a log line, and an unbounded string does neither safely.
 */
export function requireId(body: Record<string, unknown>, key: string, label = key): string {
  const raw = body[key];
  if (typeof raw !== "string") throw new ValidationError(`${label} is required.`);
  const value = raw.trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new ValidationError(`${label} is not a valid reference.`);
  return value;
}

export function optionalId(body: Record<string, unknown>, key: string, label = key): string | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  return requireId(body, key, label);
}

/**
 * A coordinate pair, checked for being on Earth rather than merely numeric.
 *
 * `{ lat: 0, lng: 0 }` is in the Gulf of Guinea and is what a broken client
 * sends; it is not refused here because it is legal, but NaN and out-of-range
 * are, and those are what a missing sensor reading produces.
 */
export function requireLatLng(
  body: Record<string, unknown>,
  key: string,
  label = key,
): { lat: number; lng: number } {
  const raw = body[key];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError(`${label} is required.`);
  const point = raw as Record<string, unknown>;
  const lat = point.lat;
  const lng = point.lng;
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new ValidationError(`${label} needs a latitude between -90 and 90.`);
  }
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new ValidationError(`${label} needs a longitude between -180 and 180.`);
  }
  return { lat, lng };
}
