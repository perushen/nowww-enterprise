import { validSouthAfricanPhone } from "@/lib/auth/profile-validation";

/**
 * What sign-up must check before it lets somebody move on.
 *
 * All three onboarding flows used to check almost nothing and let the server
 * decide at the final button. The server's message names five possible causes at
 * once -- "Enter a name, valid email, South African phone (+27), city and account
 * type" -- and by then the applicant is on a Review step where the offending
 * field is not even on screen. Somebody who typed their phone the way South
 * Africans write it filled in four steps and was told to start again, with no
 * indication of which field was wrong.
 *
 * So the same rules are applied on the step where the value is typed. The phone
 * rule is IMPORTED rather than restated: a client check that disagrees with the
 * server is worse than no client check, because it either blocks a valid number
 * or promises one the server will refuse.
 */

/**
 * Turn what a person typed into what the server accepts.
 *
 * Nobody writes +27821234567. They write 082 123 4567, or 0821234567, or
 * 27821234567, and all three mean the same number. Normalising is the same
 * decision lib/vehicle.ts made about number plates: accept how people really
 * write things and convert, rather than refusing and calling it validation.
 *
 * Returns null when it cannot be read as a South African mobile or landline.
 */
export function normaliseSouthAfricanPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Everything people put between the digits.
  const digits = raw.replace(/[\s().-]/g, "");
  if (!digits) return null;

  let national: string;
  if (digits.startsWith("+27")) national = digits.slice(3);
  else if (digits.startsWith("0027")) national = digits.slice(4);
  else if (digits.startsWith("27") && digits.length === 11) national = digits.slice(2);
  else if (digits.startsWith("0")) national = digits.slice(1);
  else national = digits;

  if (!/^[1-9]\d{8}$/.test(national)) return null;
  const candidate = `+27${national}`;
  // The server's own rule decides, so the two cannot drift apart.
  return validSouthAfricanPhone(candidate) ? candidate : null;
}

/** The same address rule the register route applies. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailProblem(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter your email address.";
  if (!EMAIL.test(value)) return "That email address does not look right. Check it and try again.";
  return null;
}

export function nameProblem(raw: string): string | null {
  // The server wants at least two characters, so asking for a name and then
  // refusing a one-letter one at the end would be the same trap again.
  if (raw.trim().length < 2) return "Enter your full name.";
  return null;
}

export function phoneProblem(raw: string): string | null {
  if (!raw.trim()) return "Enter your phone number. A driver or a store may need to reach you.";
  if (!normaliseSouthAfricanPhone(raw)) {
    return "Enter a South African number, like 082 123 4567 or +27 82 123 4567.";
  }
  return null;
}

/**
 * Passwords are only asked for when the auth service is configured, and only
 * when the person is not already signed in.
 */
export function passwordProblem(raw: string, required: boolean): string | null {
  const value = raw.trim();
  if (!required && !value) return null;
  if (value.length < 8) return "Choose a password of at least 8 characters. You will use it to sign in.";
  return null;
}
