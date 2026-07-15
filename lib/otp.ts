/** Trip / order handover OTP (Uber PIN / Careem-style) */

export function generateOtp(length = 4): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += Math.floor(Math.random() * 10).toString();
  }
  // avoid leading zeros confusion for short codes still ok as string
  return code.padStart(length, "0");
}

export function otpMatches(expected: string | null | undefined, input: string) {
  if (!expected) return false;
  return expected.trim() === String(input).trim();
}

/**
 * Strip handover OTP from captain-facing booking payloads.
 * Captains must collect the code from the customer at handover.
 * Keeps `otpVerified` so the UI can show verification state.
 */
export function publicBookingForDriver<T extends { otpCode?: string | null }>(
  booking: T,
): Omit<T, "otpCode"> & { otpCode?: undefined } {
  if (!booking || typeof booking !== "object") return booking as never;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { otpCode: _otp, ...rest } = booking;
  return rest as Omit<T, "otpCode"> & { otpCode?: undefined };
}

export function publicBookingsForDriver<T extends { otpCode?: string | null }>(
  bookings: T[],
): Array<Omit<T, "otpCode"> & { otpCode?: undefined }> {
  return bookings.map(publicBookingForDriver);
}

/** Never expose OTP in list/admin bulk responses */
export function stripOtpFields<T extends { otpCode?: string | null }>(
  booking: T,
): Omit<T, "otpCode"> & { otpCode?: null } {
  if (!booking || typeof booking !== "object") return booking as never;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { otpCode: _otp, ...rest } = booking;
  return { ...rest, otpCode: null } as Omit<T, "otpCode"> & { otpCode?: null };
}

export function stripOtpFromList<T extends { otpCode?: string | null }>(
  bookings: T[],
) {
  return bookings.map(stripOtpFields);
}
