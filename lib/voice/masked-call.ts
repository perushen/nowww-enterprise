/**
 * A phone call between two people who never see each other's number.
 *
 * NOWWW's number rings the person who pressed Call. When they answer, it dials
 * the other person, showing NOWWW's number again. Each side only ever sees
 * NOWWW. This is the provider half only: it decides nothing about who may call
 * whom, which is the caller's job.
 *
 * Built on Twilio's Calls API with inline TwiML: one request, no webhook to
 * host, nothing stored. A second provider can sit behind the same verdict.
 *
 * NEITHER NUMBER LEAVES THIS FILE. Both are personal information under POPIA,
 * and one of them is the number the other party must never learn. So neither
 * is logged, returned, or put in a verdict's detail -- and there is a test
 * asserting this file holds no console call.
 */

type CallVerdict = {
  ok: boolean;
  /** A temporary failure worth another press of the button. */
  retryable: boolean;
  /** Safe to show and to log. Never a number. */
  detail?: string;
};

const TIMEOUT_MS = 10_000;

export function maskedCallingConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      e164(process.env.NOWWW_VOICE_NUMBER ?? ""),
  );
}

/**
 * A number in the international form a phone network dials: +27821234567.
 * Null rather than a guess, because a wrong guess rings a stranger.
 */
export function e164(raw: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (/^0\d{9}$/.test(digits)) return `+27${digits.slice(1)}`;
  if (trimmed.startsWith("+") && /^\d{10,15}$/.test(digits)) return `+${digits}`;
  if (/^27\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

function xml(text: string) {
  return text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}

/**
 * Ring `caller`, then connect them to `callee`.
 *
 * `announce` is said to the caller before connecting, so they know which call
 * this is: "Connecting you to your Control Room responder."
 */
export async function placeMaskedCall(input: { caller: string; callee: string; announce: string }): Promise<CallVerdict> {
  if (!maskedCallingConfigured()) {
    return { ok: false, retryable: false, detail: "Calling is not set up on this deployment yet." };
  }
  const from = e164(process.env.NOWWW_VOICE_NUMBER!)!;
  const caller = e164(input.caller);
  const callee = e164(input.callee);
  if (!caller || !callee) return { ok: false, retryable: false, detail: "A phone number on this request could not be read." };

  const twiml =
    `<Response><Say>${xml(input.announce.slice(0, 200))}</Say>` +
    `<Dial callerId="${from}" timeout="30"><Number>${callee}</Number></Dial></Response>`;
  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN!.trim()}`).toString("base64");

  let response: Response;
  try {
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: caller, From: from, Twiml: twiml }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    return { ok: false, retryable: true, detail: "The calling service could not be reached." };
  }
  if (response.ok) return { ok: true, retryable: false };

  // Twilio's error body can quote the number it failed to dial, so only the
  // status is read, and the body is discarded unread.
  if (response.status === 429 || response.status >= 500) {
    return { ok: false, retryable: true, detail: "The calling service is busy. Try again in a moment." };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, retryable: false, detail: "The calling service refused NOWWW's credentials." };
  }
  return { ok: false, retryable: false, detail: `The calling service refused the call (HTTP ${response.status}).` };
}
