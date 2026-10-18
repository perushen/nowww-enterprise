import { randomInt, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
/** Trip / order handover OTP (handover PIN) */

/**
 * A handover code of an explicit length.
 *
 * There is deliberately no default. The one caller that took the old default
 * minted four-digit codes while every other path used six, and nobody noticed
 * because the signature made the weaker choice the easy one.
 */
export function generateOtp(length: 4 | 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += randomInt(0, 10).toString();
  }
  // avoid leading zeros confusion for short codes still ok as string
  return code.padStart(length, "0");
}

export function otpMatches(expected: string | null | undefined, input: string) {
  if (!expected) return false;
  const a = Buffer.from(expected.trim());
  const b = Buffer.from(String(input).trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export type HandoverStage = "pickup" | "delivery";
type CodeBooking = { type: string; aiAgentLog?: unknown; paidAt?: Date | string | null; createdAt?: Date | string | null };

/**
 * Engineering default: 30 minutes from issuance. Operators can configure
 * NOWWW_HANDOVER_CODE_TTL_SECONDS (60–86400); it is not an approved fare policy.
 * Changing the limit also bounds already-issued and legacy codes.
 */
export function handoverCodeTtlSeconds() {
  const value = Number(process.env.NOWWW_HANDOVER_CODE_TTL_SECONDS);
  return Number.isInteger(value) && value >= 60 && value <= 86400 ? value : 1800;
}

function jsonObject(value: unknown): Prisma.InputJsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Prisma.InputJsonObject : {};
}

/** Timing only: codes stay in their scoped private fields, never metadata. */
export function refreshHandoverTiming(meta: unknown, stage: HandoverStage, now = new Date()): Prisma.InputJsonObject {
  const log = jsonObject(meta);
  return { ...log, handoverCodes: { ...jsonObject(log.handoverCodes), [stage]: {
    issuedAt: now.toISOString(), expiresAt: new Date(now.getTime() + handoverCodeTtlSeconds() * 1000).toISOString(),
  } } };
}

/** Activate existing handover secrets once payment has committed to fulfilment. */
export function initializeHandoverCodes(meta: unknown, booking: { type: string; otpCode?: string | null; pickupCode?: string | null }, now = new Date()) {
  let log = jsonObject(meta);
  if (booking.otpCode) log = refreshHandoverTiming(log, booking.type === "RIDE" ? "pickup" : "delivery", now);
  if (booking.type !== "RIDE" && booking.pickupCode) log = refreshHandoverTiming(log, "pickup", now);
  return log;
}

export function handoverCodeValidity(booking: CodeBooking, stage: HandoverStage, now = Date.now()) {
  const log = jsonObject(booking.aiAgentLog);
  const timing = jsonObject(log.handoverCodes)[stage];
  const ttl = handoverCodeTtlSeconds() * 1000;
  if (timing !== undefined) {
    const record = jsonObject(timing);
    const issued = typeof record.issuedAt === "string" ? Date.parse(record.issuedAt) : NaN;
    const expires = typeof record.expiresAt === "string" ? Date.parse(record.expiresAt) : NaN;
    if (!Number.isFinite(issued) || !Number.isFinite(expires) || issued > now || expires <= issued) return { valid: false, reason: "invalid", expiresAt: null };
    const bounded = Math.min(expires, issued + ttl);
    return { valid: now < bounded, reason: now < bounded ? "fresh" : "expired", expiresAt: new Date(bounded).toISOString() };
  }
  // Existing rows have no issuance metadata. Their recorded payment/creation
  // time gives a bounded grace period; a missing or future date requires renewal.
  const original = booking.paidAt ?? booking.createdAt;
  const issued = original instanceof Date ? original.getTime() : typeof original === "string" ? Date.parse(original) : NaN;
  if (!Number.isFinite(issued) || issued > now) return { valid: false, reason: "unissued", expiresAt: null };
  const expires = issued + ttl;
  return { valid: now < expires, reason: now < expires ? "fresh" : "expired", expiresAt: new Date(expires).toISOString() };
}

/**
 * Strip handover OTP from General-facing booking payloads.
 * Generals must collect the code from the customer at handover.
 * Keeps `otpVerified` so the UI can show verification state.
 */
export function publicBookingForDriver<T extends { otpCode?: string | null; pickupCode?: string | null }>(
  booking: T,
): Omit<T, "otpCode"> & { otpCode?: undefined } {
  if (!booking || typeof booking !== "object") return booking as never;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { otpCode: _otp, pickupCode: _pickup, ...rest } = booking;
  return rest as Omit<T, "otpCode"> & { otpCode?: undefined };
}

export function publicBookingsForDriver<T extends { otpCode?: string | null; pickupCode?: string | null }>(
  bookings: T[],
): Array<Omit<T, "otpCode"> & { otpCode?: undefined }> {
  return bookings.map(publicBookingForDriver);
}

/** Never expose OTP in list/admin bulk responses */
 function stripOtpFields<T extends { otpCode?: string | null; pickupCode?: string | null }>(
  booking: T,
): Omit<T, "otpCode"> & { otpCode?: null } {
  if (!booking || typeof booking !== "object") return booking as never;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { otpCode: _otp, pickupCode: _pickup, ...rest } = booking;
  return { ...rest, otpCode: null } as Omit<T, "otpCode"> & { otpCode?: null };
}

export function stripOtpFromList<T extends { otpCode?: string | null; pickupCode?: string | null }>(
  bookings: T[],
) {
  return bookings.map(stripOtpFields);
}
