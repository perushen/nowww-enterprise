import { sendWhatsAppTemplate, whatsappConfigured, whatsappNumber } from "@/lib/messaging/whatsapp";

/**
 * Getting a one-time code to a person.
 *
 * WhatsApp is the channel because South Africa runs on it and SMS here is both
 * expensive and unreliable. But the caller does not know that: it asks for a
 * code to be delivered and is told whether it was, so an SMS or a voice
 * fallback can be added later without touching anything that sends a code.
 *
 * WHAT THIS DELIBERATELY WILL NOT DO. It never falls back to showing the code
 * on screen, and it never reports success when no channel is configured. A
 * one-time code that was not delivered must fail loudly: the alternative is a
 * person staring at a form that will never accept anything, with a platform
 * that believes it did its job.
 *
 * The code and the number are arguments, not log lines. Neither appears in a
 * result, and the channel below keeps them out of its errors too.
 */

export type OtpChannel = "whatsapp";

export type OtpDelivery = {
  delivered: boolean;
  channel: OtpChannel | null;
  /** True when trying again could work. False when a person must fix something. */
  retryable: boolean;
  /** Safe to log and safe to show an operator. Never the code, never the number. */
  reason?: string;
};

/** What a deployment can currently do, for the readiness check. */
export function otpChannelsAvailable(): OtpChannel[] {
  return whatsappConfigured() ? ["whatsapp"] : [];
}

export function otpDeliveryConfigured(): boolean {
  return otpChannelsAvailable().length > 0;
}

/** The template names, so a rename is one edit rather than a search. */
export const OTP_TEMPLATES = {
  /** Signing in. An authentication-category template at Meta. */
  signIn: process.env.WHATSAPP_TEMPLATE_SIGN_IN?.trim() || "nowww_sign_in_code",
  /** The handover code a customer reads to their General. */
  handover: process.env.WHATSAPP_TEMPLATE_HANDOVER?.trim() || "nowww_handover_code",
} as const;

export async function deliverOtp(input: {
  phone: string;
  code: string;
  purpose: keyof typeof OTP_TEMPLATES;
}): Promise<OtpDelivery> {
  if (!otpDeliveryConfigured()) {
    return {
      delivered: false,
      channel: null,
      retryable: false,
      reason: "no message channel is configured, so no code can be delivered",
    };
  }

  if (!whatsappNumber(input.phone)) {
    return {
      delivered: false,
      channel: null,
      retryable: false,
      reason: "the number is not one a code can be delivered to",
    };
  }

  const verdict = await sendWhatsAppTemplate({
    phone: input.phone,
    template: OTP_TEMPLATES[input.purpose],
    // An authentication template puts the code in the body and again in the
    // copy button, which is what makes it one tap on a phone.
    variables: [input.code],
    ...(input.purpose === "signIn" ? { buttonVariable: input.code } : {}),
  });

  return {
    delivered: verdict.ok,
    channel: verdict.ok ? "whatsapp" : null,
    retryable: verdict.retryable,
    reason: verdict.ok ? undefined : verdict.detail,
  };
}
