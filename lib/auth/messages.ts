/** Customer-safe explanations; never display provider URLs or token details. */
export function authMessage(error: unknown): string {
  const value = error as { code?: string; status?: number; message?: string } | null;
  if (value?.code === "over_email_send_rate_limit") return "Email sign-in has reached its sending limit. Please try again later, or use Password if you already have one.";
  if (value?.status === 429 || value?.code === "over_request_rate_limit") return "Too many sign-in attempts. Wait before requesting another link; your most recent email may still be valid.";
  if (value?.code === "email_address_not_authorized") return "Email sign-in is not yet available for this address. Contact NOWWW support, or use Password if you already have one.";
  if (value?.code === "unexpected_failure" || /error sending|smtp/i.test(value?.message || "")) return "We couldn't send your sign-in email. Please try again later, or use Password if you already have one.";
  if (value?.code === "email_address_invalid") return "Enter a valid email address.";
  if (value?.code === "invalid_credentials") return "The email or password is incorrect.";
  if (value?.code === "email_not_confirmed") return "Confirm your email first, then sign in.";
  if (value?.code === "otp_expired") return "This code or link has expired or was already used. Request a new email.";
  if (value?.code === "weak_password") return "Choose a stronger password with at least eight characters.";
  if (value?.code === "signup_disabled") return "New accounts are not available at the moment. Sign in to an existing account.";
  if (/fetch|network|timeout/i.test(value?.message || "")) return "We couldn't reach sign-in. Check your connection and try again.";
  return "Sign-in could not be completed. Please try again.";
}

export function callbackErrorMessage(code: string | null): string | null {
  if (code === "expired") return "This sign-in link has expired or was already used. Request a new link.";
  if (code === "browser") return "This older link needs the browser that requested it. Request a new email here, or enter the email code if one is included.";
  // The provider signed them in but gave us no verified email address. X does
  // this routinely; there is nothing the customer can do about it from here.
  if (code === "email") return "That provider did not share a verified email address, which this account needs. Sign in with email instead, or use Google or Apple.";
  if (code) return "We couldn't verify this sign-in link. Request a new link and try again.";
  return null;
}
