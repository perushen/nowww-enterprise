/**
 * The car, as data rather than as a sentence.
 *
 * Driver onboarding collects make, model, year, plate and colour, joins them
 * into one display string, and files the parts in a JSON blob on the User row.
 * That is fine for showing and useless for everything else: a rider has to be
 * told which car is arriving, and an operator has to be able to find it
 * afterwards. Both need the registration as a value.
 */

/** Long enough for a personalised plate, short enough to refuse an essay. */
const MAX_PLATE = 16;
const MAX_TEXT = 40;
/** A car older than the first motor car is a typo; next year's model is not. */
const EARLIEST_YEAR = 1900;

export type VehicleIdentity = {
  plate: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleYear: number | null;
  vehicleColour: string | null;
};

/**
 * Put a registration into one shape so that two people typing the same car
 * produce the same string.
 *
 * Upper case, and every space, hyphen and dot removed: "CA 123-456", "ca123456"
 * and "CA.123.456" are one registration and must compare equal, or a search
 * after an incident finds nothing.
 *
 * DELIBERATELY NOT FORMAT-CHECKED. South African registrations differ by
 * province -- CA 123-456, ND 123-456, BB 12 BB GP -- and personalised plates are
 * legal and largely unconstrained. Any pattern tight enough to be worth having
 * would refuse real cars, and refusing a real driver at sign-up is a worse
 * failure than storing an odd-looking plate an operator can read.
 */
export function normalisePlate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(/[\s.-]/g, "").toUpperCase();
  if (!value) return null;
  // Not a plate: control characters, or something that is not a registration at
  // all. Letters and digits only, which every format above satisfies.
  if (!/^[A-Z0-9]+$/.test(value)) return null;
  return value.slice(0, MAX_PLATE);
}

function text(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/\s+/g, " ");
  return value ? value.slice(0, MAX_TEXT) : null;
}

function year(raw: unknown): number | null {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim()) : NaN;
  if (!Number.isInteger(value)) return null;
  // Next year's models are sold this year, so the ceiling is not today.
  if (value < EARLIEST_YEAR || value > new Date().getFullYear() + 1) return null;
  return value;
}

/**
 * Read a vehicle out of whatever onboarding submitted.
 *
 * Every field is optional and a value that cannot be read becomes null rather
 * than an error: this runs inside sign-up, and refusing to create a driver's
 * account over an unparseable model name would be the wrong trade. What is
 * known is stored; what is not is blank, and blank is honest.
 */
export function readVehicleIdentity(input: unknown): VehicleIdentity {
  const source = (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  return {
    plate: normalisePlate(source.plate),
    vehicleMake: text(source.make ?? source.vehicleMake),
    vehicleModel: text(source.model ?? source.vehicleModel),
    vehicleYear: year(source.year ?? source.vehicleYear),
    vehicleColour: text(source.color ?? source.colour ?? source.vehicleColour),
  };
}

/** True when two submissions describe a different car. */
export function vehicleChanged(before: Partial<VehicleIdentity>, after: VehicleIdentity): boolean {
  return (
    (before.plate ?? null) !== after.plate ||
    (before.vehicleMake ?? null) !== after.vehicleMake ||
    (before.vehicleModel ?? null) !== after.vehicleModel ||
    (before.vehicleYear ?? null) !== after.vehicleYear ||
    (before.vehicleColour ?? null) !== after.vehicleColour
  );
}
