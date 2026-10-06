/**
 * Sending a WhatsApp message through Meta's Cloud API.
 *
 * The provider half only: everything here talks to Meta and none of it touches
 * the database or decides who should be messaged.
 *
 * TWO THINGS NEVER LEAVE THIS FILE, and the reason is POPIA rather than taste.
 * A phone number is personal information and a one-time code is a credential,
 * so neither is logged, returned in an error, or put in a verdict's detail.
 * What a caller learns is whether it was delivered and whether retrying could
 * help. There is a test asserting this file contains no console call.
 *
 * ON TEMPLATES. Outside a 24-hour customer-initiated window, WhatsApp only
 * permits a message built from a template Meta has approved in advance, and
 * authentication templates are their own category with their own rules. So a
 * send names a template and supplies its variables; free text is not an option
 * this file offers, because it would fail at the provider in exactly the case
 * that matters -- reaching somebody who has not written in first.
 *
 * The one exception is a reply. When somebody writes in, WhatsApp opens a
 * 24-hour window in which the business may answer in its own words, and that
 * is the only thing `sendWhatsAppReply` is for: answering a message that has
 * just arrived. It is not a way to start a conversation, and Meta refuses it
 * outside the window, which is reported as unreachable rather than retried.
 */

export type WhatsAppVerdict = {
  ok: boolean;
  /** The number cannot receive WhatsApp at all. Stop trying this channel. */
  unreachable: boolean;
  /** A temporary failure. The same send is worth another attempt. */
  retryable: boolean;
  /** Safe for a log: never the number, never the code, never Meta's echo of either. */
  detail?: string;
};

const ok = (): WhatsAppVerdict => ({ ok: true, unreachable: false, retryable: false });
const unreachable = (detail: string): WhatsAppVerdict => ({ ok: false, unreachable: true, retryable: false, detail });
const retry = (detail: string): WhatsAppVerdict => ({ ok: false, unreachable: false, retryable: true, detail });
const refused = (detail: string): WhatsAppVerdict => ({ ok: false, unreachable: false, retryable: false, detail });

const TIMEOUT_MS = 10_000;
/** Keep the existing pin unless an operator chooses a verified supported version. */
export function whatsappGraphVersion(): string | null {
  const version = process.env.WHATSAPP_API_VERSION?.trim() || "v21.0";
  return /^v\d{1,3}\.\d{1,2}$/.test(version) ? version : null;
}

export function whatsappConfigured(): boolean {
  return Boolean(
    /^\d+$/.test(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "") &&
      process.env.WHATSAPP_ACCESS_TOKEN?.trim() && whatsappGraphVersion(),
  );
}

/**
 * The number as WhatsApp wants it: digits only, country code included, no plus.
 *
 * Returns null rather than guessing. A number this cannot read is not sent to,
 * because a wrong destination for a one-time code is somebody else's code.
 */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/[^\d]/g, "");
  // South African numbers arrive as +27XXXXXXXXX from the platform's own
  // validation, and as 0XXXXXXXXX from a person typing. Both are accepted;
  // anything else must already carry its country code.
  if (/^0\d{9}$/.test(digits)) return `27${digits.slice(1)}`;
  if (/^27\d{9}$/.test(digits)) return digits;
  if (/^\d{10,15}$/.test(digits)) return digits;
  return null;
}

type TemplateSend = {
  phone: string;
  /** The template's name as approved in the Meta dashboard. */
  template: string;
  /** Approved templates carry a language; Meta rejects a mismatch. */
  language?: string;
  /** Positional body variables, in the order the template declares them. */
  variables?: string[];
  /** An authentication template's button copies the code. */
  buttonVariable?: string;
};

export async function sendWhatsAppTemplate(input: TemplateSend): Promise<WhatsAppVerdict> {
  if (!whatsappConfigured()) return refused("WhatsApp is not configured on this deployment");

  const to = whatsappNumber(input.phone);
  if (!to) return unreachable("the number could not be read as a WhatsApp destination");

  const components: Array<Record<string, unknown>> = [];
  if (input.variables?.length) {
    components.push({
      type: "body",
      parameters: input.variables.map((text) => ({ type: "text", text })),
    });
  }
  if (input.buttonVariable) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: input.buttonVariable }],
    });
  }

  return deliver({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: input.template,
      language: { code: input.language || "en" },
      ...(components.length ? { components } : {}),
    },
  });
}

/**
 * The most one message may carry: Meta refuses a text body over 4,096
 * characters. The replies composed for Noah are kept far shorter than this; it
 * is a ceiling, not a target.
 */
export const WHATSAPP_REPLY_LIMIT = 4096;

/**
 * At most this many messages for one reply. Enough for the longest answer Noah
 * composes, and few enough that a runaway answer cannot fill somebody's chat.
 */
const MAX_REPLY_PARTS = 3;

/**
 * A long reply as several messages, each under the limit, broken between
 * paragraphs where it can be, then between lines, and only mid-line when a
 * single line is itself too long.
 *
 * Split rather than cut, because what comes last in Noah's answers is what
 * matters most: the "Review and pay" link and the line saying nothing has been
 * ordered. Cutting the end off took exactly those.
 */
export function whatsappReplyParts(text: string, limit = WHATSAPP_REPLY_LIMIT): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit && parts.length < MAX_REPLY_PARTS - 1) {
    const window = rest.slice(0, limit + 1);
    const paragraph = window.lastIndexOf("\n\n");
    const line = window.lastIndexOf("\n");
    // Not so early that a part is mostly empty: a break in the first half is
    // ignored in favour of the next kind of break.
    const at = paragraph > limit / 2 ? paragraph : line > limit / 2 ? line : limit;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  // A bounded answer must still retain its final checkout link and disclaimer.
  const omitted = "[More detail omitted; open NOWWW to review the selection.]\n\n";
  const prefix = omitted.slice(0, limit);
  const tailLength = Math.max(0, limit - prefix.length);
  parts.push(rest.length > limit
    ? prefix + (tailLength ? rest.slice(-tailLength) : "")
    : rest);
  return parts.filter(Boolean);
}

/** Answer a message somebody has just sent, in plain text. */
export async function sendWhatsAppReply(input: { phone: string; text: string }): Promise<WhatsAppVerdict> {
  if (!whatsappConfigured()) return refused("WhatsApp is not configured on this deployment");
  const to = whatsappNumber(input.phone);
  if (!to) return unreachable("the number could not be read as a WhatsApp destination");
  const parts = whatsappReplyParts(input.text);
  if (!parts.length) return refused("there was nothing to send");

  // In order, one at a time, and stopping at the first failure: a second half
  // arriving without its first reads as a different answer.
  let verdict = ok();
  for (const body of parts) {
    verdict = await deliver({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      // A link in the reply is to this platform; a preview card of it adds
      // nothing a person on a slow connection wants to download.
      text: { body, preview_url: false },
    });
    if (!verdict.ok) return verdict;
  }
  return verdict;
}

/** One request to Meta, read into a verdict that holds neither the number nor the text. */
async function deliver(payload: Record<string, unknown>): Promise<WhatsAppVerdict> {
  let response: Response;
  try {
    response = await fetch(
      `https://graph.facebook.com/${whatsappGraphVersion()}/${process.env.WHATSAPP_PHONE_NUMBER_ID!.trim()}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN!.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
        redirect: "error",
      },
    );
  } catch {
    // A timeout or a reset. The message may or may not have been accepted, and
    // a duplicated one-time code is a nuisance rather than a loss, so this is
    // retryable -- unlike a transfer, where the same uncertainty is expensive.
    return retry("the provider could not be reached");
  }

  if (response.ok) return ok();

  /**
   * Meta's error body echoes the destination number, so it is read for its
   * codes and then discarded. Nothing from it reaches the verdict.
   */
  const body = (await response.json().catch(() => null)) as
    | { error?: { code?: number; error_subcode?: number; message?: string } }
    | null;
  const code = body?.error?.code;

  if (response.status === 429 || code === 80007 || code === 130429) {
    return retry("the provider is rate limiting this number");
  }
  if (response.status >= 500) return retry("the provider is unavailable");
  if (code === 131026 || code === 131047 || code === 131051) {
    // Not a WhatsApp user, outside the allowed window, or an unsupported type.
    return unreachable("this number cannot receive this message on WhatsApp");
  }
  if (code === 132000 || code === 132001 || code === 132005 || code === 132007 || code === 132012 || code === 132015) {
    // The template is missing, unapproved, paused, or its variables do not
    // match what Meta approved. A person has to fix this in the dashboard.
    return refused("the message template is not approved or does not match");
  }
  if (response.status === 401 || response.status === 403 || code === 190) {
    return refused("the WhatsApp access token was rejected");
  }
  return refused(`the provider refused the message (HTTP ${response.status})`);
}
