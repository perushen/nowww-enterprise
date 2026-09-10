import { randomInt, timingSafeEqual } from "node:crypto";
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
export function stripOtpFields<T extends { otpCode?: string | null; pickupCode?: string | null }>(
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
