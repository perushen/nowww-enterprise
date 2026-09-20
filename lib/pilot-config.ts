/**
 * Every operational limit the pilot runs on, in one place.
 *
 * These were previously hard-coded constants scattered through dispatch and
 * routing, which made them impossible to review and impossible for an operator
 * to see. They are read from the environment with documented defaults so the
 * pilot can be tuned without a deploy, and surfaced on `/api/health` so the
 * values in force are visible rather than assumed.
 *
 * None of these are approved commercial policy. They are safe starting points.
 */

function positiveNumber(raw: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > max) return fallback;
  return value;
}

export type PilotConfig = {
  /** How long a driver has to accept an offer before it lapses. */
  offerTtlSeconds: number;
  /** How long the platform keeps trying to find a driver before giving up. */
  dispatchMaxSeconds: number;
  /** How long a merchant has to start preparing a paid order. */
  merchantResponseSeconds: number;
  /** Pickup radius for the first wave of offers. */
  dispatchRadiusKm: number;
  /** The widest a later wave may reach. Waves never leave this radius. */
  dispatchMaxRadiusKm: number;
  /** How many drivers a single wave may offer to at once. */
  offersPerWave: number;
  /** Oldest acceptable GPS fix for a dispatchable driver. */
  locationFreshnessSeconds: number;
  /** Worst acceptable GPS accuracy for a dispatchable driver. */
  locationAccuracyMetres: number;
  /** Longest trip the pilot will quote. */
  maxTripKm: number;
};

export function pilotConfig(): PilotConfig {
  return {
    offerTtlSeconds: positiveNumber(process.env.NOWWW_OFFER_TTL_SECONDS, 45, 600),
    dispatchMaxSeconds: positiveNumber(process.env.NOWWW_DISPATCH_MAX_SECONDS, 600, 7200),
    merchantResponseSeconds: positiveNumber(process.env.NOWWW_MERCHANT_RESPONSE_SECONDS, 600, 7200),
    dispatchRadiusKm: positiveNumber(process.env.NOWWW_DISPATCH_RADIUS_KM, 15, 100),
    dispatchMaxRadiusKm: positiveNumber(process.env.NOWWW_DISPATCH_MAX_RADIUS_KM, 25, 100),
    offersPerWave: positiveNumber(process.env.NOWWW_OFFERS_PER_WAVE, 5, 50),
    locationFreshnessSeconds: positiveNumber(process.env.NOWWW_LOCATION_FRESHNESS_SECONDS, 90, 900),
    locationAccuracyMetres: positiveNumber(process.env.NOWWW_LOCATION_ACCURACY_METRES, 200, 2000),
    maxTripKm: positiveNumber(process.env.NOWWW_MAX_TRIP_KM, 50, 1000),
  };
}

/**
 * What chat is allowed to be.
 *
 * Separate from the dispatch limits because these are privacy and retention
 * decisions rather than operational ones, and because someone reviewing how
 * long a conversation is kept should not have to read past offer waves.
 */
export type ChatConfig = {
  /** How long after a booking ends the two sides can still sort something out. */
  supportWindowMinutes: number;
  /** Longest single message. Long enough for an address, short enough not to be a document. */
  messageMaxLength: number;
  /** Messages returned in one page of history. */
  pageSize: number;
  /**
   * How long a conversation is kept after it closes.
   *
   * Chat is personal data about two identifiable people and is kept only as
   * long as a dispute could reasonably need it. Deleting it is the recovery
   * sweep's job; this is the number it works to.
   */
  retentionDays: number;
  /** How long one "typing" report lasts before it expires on its own. */
  typingSeconds: number;
  /** How recently someone must have looked to count as active now. */
  presenceSeconds: number;
};

export function chatConfig(): ChatConfig {
  return {
    supportWindowMinutes: positiveNumber(process.env.NOWWW_CHAT_SUPPORT_WINDOW_MINUTES, 120, 10_080),
    messageMaxLength: positiveNumber(process.env.NOWWW_CHAT_MESSAGE_MAX_LENGTH, 1000, 4000),
    pageSize: positiveNumber(process.env.NOWWW_CHAT_PAGE_SIZE, 50, 200),
    retentionDays: positiveNumber(process.env.NOWWW_CHAT_RETENTION_DAYS, 90, 3650),
    typingSeconds: positiveNumber(process.env.NOWWW_CHAT_TYPING_SECONDS, 8, 60),
    presenceSeconds: positiveNumber(process.env.NOWWW_CHAT_PRESENCE_SECONDS, 60, 900),
  };
}

/**
 * The radius a given wave reaches.
 *
 * Wave 1 uses the configured radius; each later wave widens by half of it, and
 * nothing ever exceeds the maximum. A pilot that cannot serve an address should
 * fail rather than quietly dispatch someone an hour away.
 */
export function waveRadiusKm(wave: number, config = pilotConfig()) {
  const widened = config.dispatchRadiusKm * (1 + Math.max(0, wave - 1) * 0.5);
  return Math.min(widened, config.dispatchMaxRadiusKm);
}

/** True once the platform has spent its whole dispatch budget on this booking. */
export function dispatchExhausted(openedAt: Date | null, now = Date.now(), config = pilotConfig()) {
  if (!openedAt) return false;
  return now - openedAt.getTime() > config.dispatchMaxSeconds * 1000;
}

/** True once a merchant has had its whole window to respond to a paid order. */
export function merchantOverdue(paidAt: Date | null, now = Date.now(), config = pilotConfig()) {
  if (!paidAt) return false;
  return now - paidAt.getTime() > config.merchantResponseSeconds * 1000;
}

/**
 * Whether people may send each other files.
 *
 * Off, and off by default for a reason: an attachment needs size limits, type
 * checking and malware scanning, and NOWWW has none of those. A photo of a
 * delivered parcel is genuinely useful and it is not worth an unscanned upload
 * path, so the API refuses attachments with an explanation rather than
 * pretending the field does not exist.
 */
export function chatAttachmentsEnabled() {
  return process.env.NOWWW_CHAT_ATTACHMENTS === "true";
}
